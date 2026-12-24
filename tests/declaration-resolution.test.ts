import assert from 'node:assert/strict';
import {setup, names, modes} from './metadata-project.js';
import {test} from 'vitest';
import {readFile, rm, writeFile, symlink, cp} from 'node:fs/promises';
import {join} from 'node:path';
import {
  base,
  sampleManifest,
  type ManifestModule,
} from './fixtures/declaration-metadata.mjs';
import {AnalysisCapability} from '../packages/analyzer-core/dist/index.js';

test('disk misses, redirection and failed validations agree with a new project', async (t) => {
  const {check, manifest, dist, js, pkg, declaration} = await setup(
    t.onTestFinished,
    {
      manifest: true,
    }
  );
  const original = await readFile(declaration, 'utf8');
  const packageFile = join(pkg, 'package.json');
  const info: {exports: Record<string, {default: string}>} = JSON.parse(
    await readFile(packageFile, 'utf8')
  );
  const files = new Map(
    await Promise.all(
      ['base', 'cards', 'index', 'extra'].map(
        async (n) => [n, await readFile(join(dist, n + '.js'), 'utf8')] as const
      )
    )
  );
  for (const name of files.keys()) await rm(join(dist, name + '.js'));
  await rm(manifest);
  await check('lazy', async ({registry, analyze, record}) => {
    assert.deepEqual(names(record), []);
    async function refresh(expected: string[]) {
      await registry.update([]);
      const current = (await analyze()).record;
      assert.deepEqual(names(current), expected);
      await check('eager', async ({record: fresh}) => {
        assert.deepEqual(current.bindingEvidence, fresh.bindingEvidence);
        assert.deepEqual(current.analysis, fresh.analysis);
        assert.deepEqual(names(current), names(fresh));
      });
    }
    await writeFile(manifest, JSON.stringify(sampleManifest()));
    await refresh(['appearance']);
    await writeFile(manifest, JSON.stringify(sampleManifest('rebuilt')));
    await refresh(['rebuilt']);
    await rm(manifest);
    await refresh([]);
    for (const [name, text] of files)
      await writeFile(join(dist, name + '.js'), text);
    await refresh(['appearance']);
    const stable = registry.current();
    await assert.rejects(
      registry.update([{fileName: js, text: 'broken'}], {
        signal: AbortSignal.abort(),
      }),
      {name: 'AbortError'}
    );
    assert.equal(registry.current(), stable);
    await cp(dist, join(pkg, 'alternate'), {recursive: true});
    await writeFile(
      join(pkg, 'alternate/base.js'),
      files.get('base')!.replace('appearance', 'alternate')
    );
    for (const entry of Object.values(info.exports))
      entry.default = entry.default.replace('dist', 'alternate');
    await writeFile(packageFile, JSON.stringify(info));
    await refresh(['alternate']);
    assert.deepEqual(names(stable!.byTagName('x-direct')), ['appearance']);
    assert.equal(await readFile(declaration, 'utf8'), original);
  });
});

test('registration, documented events and an independent subclass override survive without a type map', async (t) => {
  const {check, dist, js} = await setup(t.onTestFinished, {
    baseSource: base.replace(
      'export class Base',
      '/** @fires {Event} reset - Restored. */\nexport class Base'
    ),
  });
  const declaration = join(dist, 'cards.d.ts');
  const runtime = join(dist, 'cards.js');
  await writeFile(
    declaration,
    (await readFile(declaration, 'utf8')).replace(
      /declare global\s*\{[^]*?\n\}/,
      ''
    )
  );
  const helper =
    "import {__decorate} from 'tslib'; import {property as prop} from 'lit/decorators.js';\n";
  const source = await readFile(runtime, 'utf8');
  await writeFile(
    js,
    (await readFile(js, 'utf8')) + "\nthrow new Error('never load');"
  );
  for (const option of [
    "{attribute:'new-name'}",
    '{attribute:false}',
    'settings',
  ]) {
    await writeFile(
      runtime,
      helper +
        source +
        '\n__decorate([prop(' +
        option +
        ')], Direct.prototype, "variant", void 0);'
    );
    await check('lazy', async ({record, view}) => {
      assert.equal(
        record.declaration.events!.find((e) => e.name === 'reset')!.description,
        'Restored.'
      );
      assert.deepEqual(
        names(record),
        option.includes('new-name') ? ['new-name'] : []
      );
      assert.deepEqual(names(view.byTagName('x-mixed')), ['appearance']);
      assert.equal(!!record.analysis.incomplete, option === 'settings');
    });
  }
});

test('nested versions and ambiguous bases cannot borrow a matching field', async (t) => {
  const {app, pkg, dist, check, file} = await setup(t.onTestFinished, {
    installed: true,
  });
  const nested = join(app, 'nested/node_modules/metadata-kit');
  await cp(pkg, nested, {recursive: true});
  for (const [root, version] of [
    [pkg, '1.0.0'],
    [nested, '2.0.0'],
  ]) {
    const path = join(root, 'package.json');
    await writeFile(
      path,
      JSON.stringify({...JSON.parse(await readFile(path, 'utf8')), version})
    );
  }
  for (const name of ['cards.d.ts', 'cards.js', 'base.js']) {
    const path = join(nested, 'dist', name);
    await writeFile(
      path,
      (await readFile(path, 'utf8'))
        .replaceAll('x-', 'y-')
        .replaceAll('appearance', 'nested-only')
    );
  }
  await writeFile(
    join(app, 'nested/view.ts'),
    "import {Direct} from 'metadata-kit/cards';export {Direct};"
  );
  await writeFile(
    file,
    "import './nested/view.js';\n" +
      (await readFile(file, 'utf8')).replace(
        '`;',
        '<y-direct nested-only="wide"></y-direct>`;'
      )
  );
  const cards = join(dist, 'cards.d.ts');
  await writeFile(
    cards,
    (await readFile(cards, 'utf8'))
      .replace('class Extra {', 'class Extra extends Base {')
      .replace('Ctor<Extra> & typeof Base', 'typeof Extra & typeof Base')
  );
  for (const mode of modes)
    await check(mode, async ({record, view}) => {
      assert.deepEqual(names(record), ['appearance']);
      assert.deepEqual(names(view.byTagName('y-direct')), ['nested-only']);
      assert.deepEqual(names(view.byTagName('x-mixed')), []);
      assert.ok(view.byTagName('x-mixed')!.analysis.incomplete);
    });
});

test('only an exact inherited reference in the same manifest can identify a base field', async (t) => {
  const manifest = {
    schemaVersion: '1.0.0',
    modules: [
      {
        kind: 'javascript-module',
        path: 'dist/cards.js',
        declarations: [
          {
            kind: 'class',
            name: 'Direct',
            attributes: [
              {
                name: 'appearance',
                fieldName: 'variant',
                inheritedFrom: {
                  module: 'dist/base.js',
                  name: 'Base',
                  package: undefined as string | undefined,
                },
              },
            ],
          },
        ],
      },
    ],
  };
  const {check, manifest: path} = await setup(t.onTestFinished, {
    runtime: false,
    manifest,
  });
  await check('lazy', async ({record}) =>
    assert.deepEqual(names(record), ['appearance'])
  );
  manifest.modules[0].declarations[0].attributes[0].inheritedFrom.package =
    'unrelated';
  await writeFile(path, JSON.stringify(manifest));
  await check('lazy', async ({record}) => assert.deepEqual(names(record), []));
});

test('same installed selection with stale field documentation and a rebuilt alias', async (t) => {
  const {check, input, app, js, cli} = await setup(t.onTestFinished, {
    count: 2,
    manifest: true,
    baseSource: base.replace(
      '  @property({type:',
      '  /** @attr appearance - Choose the style. */\n  @property({type:'
    ),
  });
  const runtime = await readFile(js, 'utf8');
  await writeFile(js, runtime.replace("'appearance'", "'variant-name'"));
  const first = await input(
    '<x-direct appearance="wide" variant-name="bad"></x-direct>'
  );
  await writeFile(
    join(app, 'view1.ts'),
    first.replace(
      'appearance="wide" variant-name="bad"',
      'variant-name="bad" appearance="wide"'
    )
  );
  await check('lazy', async ({result}) => {
    assert.equal(
      result.diagnostics[0].range.start,
      first.indexOf('variant-name')
    );
    assert.deepEqual(result.issues, []);
  });
  const report = cli('view.ts', 'view1.ts');
  assert.equal(report.status, 1);
  assert.match(report.stdout, /Checked 2 files. 2 errors/);
  assert.doesNotMatch(report.stdout, /Incomplete coverage/);
  assert.equal(report.stdout, cli('view1.ts', 'view.ts').stdout);
  await input('<!-- @ts-ignore --><x-direct variant-name="bad"></x-direct>');
  assert.equal(cli('view.ts').status, 0);
});

test('unbuilt maps, omitted accessors and partial metadata keep canonical visibility', async (t) => {
  const manifest = sampleManifest('stale');
  const model = manifest.modules[0].declarations[0];
  model.attributes.push(
    {name: 'secret', fieldName: 'secret'},
    {name: 'protected', fieldName: 'internal'}
  );
  const baseSource = base.replace(
    '  plain',
    `
  private secret=true;
  protected internal=true;
  @property({attribute:'confirmed'}) get choice(){return 'on';}
  plain`
  );
  const {check, js, pkg, declaration, file, input} = await setup(
    t.onTestFinished,
    {
      manifest,
      baseSource,
    }
  );
  const source = await input(
    '<x-direct ></x-direct><x-direct .cho></x-direct><x-direct confirmed></x-direct>'
  );
  await writeFile(
    declaration + '.map',
    JSON.stringify({
      version: 3,
      sources: ['../base.ts'],
      names: [],
      mappings: 'AAAA',
    })
  );
  await writeFile(pkg + '/base.ts', baseSource.replace('confirmed', 'unbuilt'));
  for (const mode of modes)
    await check(mode, async ({record, session}) => {
      assert.deepEqual(names(record).sort(), ['appearance', 'confirmed']);
      const def = await session.definition(
        file,
        source.indexOf('confirmed') + 1
      );
      assert.equal(def!.target.fileName, declaration);
      const props = await session.complete(file, source.indexOf('.cho') + 4);
      assert.ok(
        !props.some((item) =>
          ['secret', 'internal', 'choice'].includes(item.label)
        )
      );
      const labels = await session.complete(
        file,
        source.indexOf(' ></x-direct>') + 1
      );
      assert.ok(labels.some((item) => item.label === 'confirmed'));
    });
  await rm(js);
  await check('lazy', async ({record}) =>
    assert.deepEqual(names(record), ['stale'])
  );
});

test('blocked metadata access can recover without a source or declaration edit', async (t) => {
  const {check, js} = await setup(t.onTestFinished, {manifest: true});
  let denied = true;
  await check(
    'lazy',
    async ({registry, analyze, record}) => {
      assert.deepEqual(names(record), ['appearance']);
      assert.ok(record.analysis.incomplete);
      denied = false;
      await registry.update([]);
      const current = (await analyze()).record;
      assert.deepEqual(names(current), ['appearance']);
      assert.equal(current.analysis.incomplete, 0);
      denied = true;
      await registry.update([]);
      const fallback = (await analyze()).record;
      assert.deepEqual(names(fallback), ['appearance']);
      assert.ok(fallback.analysis.incomplete);
      assert.deepEqual(names(current), ['appearance']);
    },
    {allowRead: (path) => path !== js || !denied}
  );
});

test('consumer export and local non-exported declaring base must both match', async (t) => {
  const {check, dist, js, declaration} = await setup(t.onTestFinished);
  const dts = join(dist, 'cards.d.ts');
  const runtime = join(dist, 'cards.js');
  const combined = async (file: string, owner: string) => {
    const source = await readFile(file, 'utf8');
    const internal = (await readFile(owner, 'utf8')).replace('export ', '');
    await writeFile(
      file,
      internal +
        '\n' +
        source.replace(/import \{ Base \} from '.\/base.js';/, '')
    );
  };
  await combined(dts, declaration);
  await combined(runtime, js);
  const source = await readFile(runtime, 'utf8');
  for (const mode of modes)
    await check(mode, async ({record}) => {
      assert.deepEqual(names(record), ['appearance']);
      assert.equal(
        record.members.find((m) => m.memberName === 'variant')!.declaration
          .fileName,
        dts
      );
    });
  await writeFile(
    runtime,
    source.replace('Direct extends Base', 'Direct extends HTMLElement')
  );
  await check('lazy', async ({record}) => assert.deepEqual(names(record), []));
});

test('a symlink loop or redirected package entry cannot grant a stale CEM binding', async (t) => {
  const {check, pkg, dist, js, input} = await setup(t.onTestFinished, {
    manifest: true,
  });
  await input('<x-direct appearance="wide"></x-direct>');
  await rm(js);
  await symlink(join(pkg, '../consumer/view.ts'), js);
  for (const mode of modes)
    await check(
      mode,
      async ({record, result}) => {
        assert.deepEqual(names(record), []);
        assert.ok(record.analysis.incomplete & AnalysisCapability.attributes);
        assert.deepEqual(result.diagnostics, []);
        assert.ok(
          result.issues.some((i) => i.code === 'unknown-template-member')
        );
      },
      {},
      {'no-unknown-attribute': 'warn'}
    );
  await rm(js);
  await symlink('base.js', js);
  await check('lazy', async ({record}) => {
    assert.deepEqual(names(record), []);
    assert.ok(record.analysis.incomplete);
  });
  const path = join(pkg, 'package.json');
  const info = JSON.parse(await readFile(path, 'utf8'));
  info.exports['./cards'].default = './dist/other.js';
  await writeFile(path, JSON.stringify(info));
  await writeFile(join(dist, 'other.js'), "export {Direct} from './other.js';");
  await check('eager', async ({record}) => {
    assert.deepEqual(names(record), []);
    assert.ok(record.analysis.incomplete);
  });
});

test('superseded parsing never publishes metadata over the leased view', async (t) => {
  const {check, js} = await setup(t.onTestFinished, {manifest: true});
  let cancel: (() => void) | undefined;
  const runtime = await readFile(js, 'utf8');
  for (const mode of modes)
    await check(
      mode,
      async ({registry, view, record, analyze}) => {
        const controller = new AbortController();
        const update = [
          {fileName: js, text: runtime.replace('appearance', 'after-cancel')},
        ];
        cancel = () => controller.abort();
        await assert.rejects(
          registry.update(update, {signal: controller.signal}),
          {name: 'AbortError'}
        );
        cancel = undefined;
        assert.equal(registry.current(), view);
        assert.deepEqual(names(record), ['appearance']);
        await registry.update(update);
        assert.deepEqual(names((await analyze()).record), ['after-cancel']);
        assert.deepEqual(names(record), ['appearance']);
      },
      {
        observe(event) {
          if (event === 'parses') cancel?.();
        },
      }
    );
});

for (const mode of modes) {
  test(
    mode +
      ' identifies source decorators by local symbols without loading framework declarations',
    async (t) => {
      const {js, check, input} = await setup(t.onTestFinished);
      const source = base
        .replace(": 'compact' | 'wide'", '')
        .replace('{property, state}', '{property as prop, state as internal}')
        .replaceAll('@property', '@prop')
        .replace('@state', '@internal')
        .replace('  plain', '  @property() plain');
      await writeFile(js, "import {property} from 'unrelated';\n" + source);
      await input('<x-direct appearance="wide" pending mystery></x-direct>');
      await check(
        mode,
        async ({record, result}) => {
          assert.deepEqual(names(record), ['appearance']);
          assert.deepEqual(
            record.memberConfigurations!.map((c) => [
              c.memberName,
              c.origin,
              c.attribute.kind,
            ]),
            [
              ['variant', 'decorator', 'explicit'],
              ['hiddenValue', 'decorator', 'disabled'],
              ['pending', 'decorator', 'disabled'],
            ]
          );
          assert.deepEqual(
            result.diagnostics.map((d) => d.source),
            ['no-unknown-attribute', 'no-unknown-attribute']
          );
        },
        {},
        {'no-unknown-attribute': 'warn'}
      );
    }
  );

  for (const kind of ['bootstrap', 'tag', 'export']) {
    test(
      mode + ' binds and removes an external ' + kind + ' registration',
      async (t) => {
        const manifest = sampleManifest();
        const module: ManifestModule = {
          kind: 'javascript-module',
          path: 'dist/cards.js',
          declarations: [{name: 'Direct', kind: 'class'}],
        };
        manifest.modules.push(module);
        if (kind === 'tag')
          Object.assign(module.declarations![0], {
            customElement: true,
            tagName: 'x-direct',
          });
        if (kind === 'export')
          module.exports = [
            {
              kind: 'custom-element-definition',
              name: 'x-direct',
              declaration: {name: 'Direct', module: 'dist/cards.js'},
            },
          ];
        const {
          check,
          dist,
          manifest: path,
          declaration,
        } = await setup(t.onTestFinished, {
          runtime: kind === 'bootstrap',
          manifest,
        });
        await writeFile(
          join(dist, 'cards.d.ts'),
          "import {Base} from './base.js'; export declare class Direct extends Base {} export declare class Mixed extends Base {}"
        );
        const bootstrap = join(dist, 'bootstrap.js');
        if (kind === 'bootstrap') {
          await writeFile(
            join(dist, 'cards.js'),
            "import {Base} from './base.js';export class Direct extends Base {} export class Mixed extends Base {}"
          );
          for (const ext of ['js', 'd.ts']) {
            const file = join(dist, 'index.' + ext);
            await writeFile(
              file,
              "import './bootstrap.js';\n" + (await readFile(file, 'utf8'))
            );
          }
          await writeFile(join(dist, 'bootstrap.d.ts'), 'export {};');
          await writeFile(
            bootstrap,
            "import {Direct as Component} from './cards.js';customElements.define('x-direct',Component);"
          );
        }
        await check(mode, async ({registry, record, analyze}) => {
          assert.deepEqual(names(record), ['appearance']);
          assert.equal(record.registrations.length, 1);
          assert.equal(
            record.registrations[0].fileName,
            kind === 'bootstrap' ? bootstrap : path
          );
          assert.equal(
            record.members.find((m) => m.memberName === 'variant')!.declaration
              .fileName,
            declaration
          );
          const type = await registry.memberType(
            record.declarationEvidence.id,
            'variant'
          );
          assert.match(
            await registry.getTypeText(type!.reference),
            /compact.*wide|wide.*compact/
          );
          if (kind === 'bootstrap') {
            // A stale manifest must not restore a registration removed from JS.
            Object.assign(module.declarations![0], {
              customElement: true,
              tagName: 'x-direct',
            });
            await writeFile(path, JSON.stringify(manifest));
            await writeFile(bootstrap, 'export {};');
          } else {
            await writeFile(path, JSON.stringify(sampleManifest()));
          }

          await registry.update([]);
          assert.equal((await analyze()).record, undefined);
          assert.deepEqual(names(record), ['appearance']);
        });
        await check(mode, async ({record}) => assert.equal(record, undefined));
      }
    );
  }

  test(
    mode +
      ' preserves standalone CEM evidence independently of incomplete name checks',
    async (t) => {
      const manifest = sampleManifest();
      manifest.modules[0].declarations[0].attributes.push({
        name: 'standalone',
        description: 'Standalone only',
      });
      const {
        check,
        input,
        file,
        manifest: path,
      } = await setup(t.onTestFinished, {runtime: false, manifest});
      const source = await input(
        '<x-direct standalone="hello" mystery></x-direct><x-direct ></x-direct>'
      );
      const pos = source.indexOf('standalone') + 2;
      for (const value of [
        manifest,
        {schemaVersion: '1.0.0', modules: []},
        '{broken',
        undefined,
      ]) {
        if (value === undefined) await rm(path);
        else
          await writeFile(
            path,
            typeof value === 'string' ? value : JSON.stringify(value)
          );
        for (const setting of ['warn', 'off'] as const)
          await check(
            mode,
            async ({record, result, session}) => {
              assert.deepEqual(result.diagnostics, []);
              assert.ok(
                record.analysis.incomplete & AnalysisCapability.attributes
              );
              assert.ok(
                record.analysis.issues.some(
                  (i) => i.code === 'attribute-metadata-unavailable'
                )
              );
              if (value !== manifest) {
                assert.deepEqual(names(record), []);
                return;
              }
              assert.deepEqual(names(record).sort(), [
                'appearance',
                'standalone',
              ]);
              assert.ok(
                !record.members.some((m) => m.memberName === 'standalone')
              );
              const hover = await session.hover(file, pos);
              assert.match(hover!.documentation!, /Standalone only/);
              assert.equal(hover!.typeText, undefined);
              assert.equal(await session.definition(file, pos), undefined);
              assert.ok(
                (
                  await session.complete(file, source.lastIndexOf(' ></') + 1)
                ).some((c) => c.label === 'standalone')
              );
              assert.ok(
                result.issues.some(
                  (i) => i.code === 'attribute-conversion-unavailable'
                )
              );
            },
            {},
            {'no-unknown-attribute': setting}
          );
      }
    }
  );

  test(
    mode + ' withholds CEM conflicts without a stale documentation fallback',
    async (t) => {
      const {check, input, file} = await setup(t.onTestFinished, {
        runtime: false,
        manifest: sampleManifest('cem-name'),
        baseSource: base.replace(
          '  @property({type:',
          '  /** @attr appearance - Retain this prose. */\n  @property({type:'
        ),
      });
      const source = await input(
        '<x-direct appearance cem-name></x-direct><x-documented appearance></x-documented>'
      );
      for (const order of [
        ['appearance', 'cem-name'],
        ['cem-name', 'appearance'],
      ])
        await check(
          mode,
          async ({record, session, result, view}) => {
            assert.deepEqual(names(record), []);
            assert.deepEqual(result.diagnostics, []);
            assert.ok(
              record.analysis.incomplete & AnalysisCapability.attributes
            );
            assert.ok(
              record.documentationEvidence!.some((e) => e.name === 'appearance')
            );
            for (const name of order) {
              const pos = source.indexOf(name) + 1;
              assert.equal(await session.hover(file, pos), undefined);
              assert.equal(await session.definition(file, pos), undefined);
            }
            assert.deepEqual(names(view.byTagName('x-documented')), [
              'appearance',
            ]);
          },
          {},
          {'no-unknown-attribute': 'warn'}
        );
    }
  );
}
