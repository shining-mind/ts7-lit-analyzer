import assert from 'node:assert/strict';
import {
  setup,
  names,
  modes,
  tags,
  type CheckContext,
} from './metadata-project.js';
import type {
  MetadataOptions,
  WebComponentRecord,
} from '../packages/analyzer-core/dist/index.js';
import {test} from 'vitest';
import {SourceMap} from 'node:module';
import {
  mkdir,
  readFile,
  rm,
  writeFile,
  symlink,
  rename,
  cp,
} from 'node:fs/promises';
import {join} from 'node:path';
import {
  base,
  bundleBase,
  sampleManifest,
  separateBase,
} from './fixtures/declaration-metadata.mjs';
import {
  AnalysisCapability,
  resolveAttribute,
} from '../packages/analyzer-core/dist/index.js';

for (const mode of modes) {
  test(
    mode + ' bundled Boolean bindings follow the installed declaring base',
    async (t) => {
      const {app, pkg, dist, check, file, cli} = await setup(t.onTestFinished, {
        installed: true,
        manifest: true,
        baseSource: base.replace(
          "plain = '';",
          [
            '@property({type: Boolean}) arrow = false;',
            '@property({type: Boolean}) modeless = false;',
          ].join('\n')
        ),
      });
      const {js, declaration, manifest} = await separateBase(
        pkg,
        join(app, '../node_modules')
      );
      await rm(manifest);
      await rm(join(pkg, 'custom-elements.json'));
      const helper = await bundleBase(js);
      const cards = join(dist, 'cards.js');
      await writeFile(
        cards,
        (await readFile(cards, 'utf8')).replace(
          /export class Direct extends Base \{\s*\}/,
          'var _Direct; var Direct = (_Direct = class Direct extends Base {}, _Direct.styles = [Base.styles], _Direct); export {Direct};'
        )
      );
      assert.match(await readFile(cards, 'utf8'), /_Direct\.styles/);
      const text = [
        "import {html} from 'lit';",
        "import {Direct} from 'metadata-kit/cards';",
        'export const element = Direct;',
        'html`<x-direct ?a></x-direct><x-direct a></x-direct>',
        '<x-direct ?arrow=${true} ?m></x-direct><x-direct .modeless=${false}></x-direct>',
        '<x-direct appearance="bad"></x-direct>`;',
      ].join('\n');
      await writeFile(file, text);
      const original = await readFile(js, 'utf8');
      const helperText = await readFile(helper, 'utf8');
      async function verify(
        {record, session}: Pick<CheckContext, 'record' | 'session'>,
        available: boolean
      ) {
        const offered = async (marker: string) => {
          const items = await session.complete(
            file,
            text.indexOf(marker) + marker.length
          );
          return items
            .map(({label}) => label)
            .filter((name) =>
              ['arrow', 'modeless', 'pending', 'hiddenvalue'].includes(name)
            );
        };
        assert.deepEqual(
          await offered(' ?a'),
          available ? ['arrow', 'modeless'] : []
        );
        assert.deepEqual(
          await offered('x-direct a'),
          available ? ['arrow', 'modeless'] : []
        );
        assert.deepEqual(await offered(' ?m'), available ? ['modeless'] : []);
        const pos = text.indexOf('?arrow=') + 2;
        assert.equal(!!(await session.hover(file, pos)), available);
        assert.equal(
          (await session.definition(file, pos))?.target.fileName,
          available ? declaration : undefined
        );
        assert.equal(
          (await session.definition(file, text.indexOf('.modeless') + 2))!
            .target.fileName,
          declaration
        );
        assert.equal(names(record).includes('arrow'), available);
        if (available) {
          assert.deepEqual(
            record
              .bindingEvidence!.filter((b) => b.status === 'disabled')
              .map((b) => b.memberName)
              .sort(),
            ['hiddenValue', 'pending']
          );
        }
      }
      let denied = false;
      await check(
        mode,
        async (context) => {
          await verify(context, true);
          async function refresh(available: boolean) {
            await context.registry.update([]);
            const next = await context.analyze();
            assert.equal(
              !!(
                next.record.analysis.incomplete & AnalysisCapability.attributes
              ),
              !available
            );
            await verify({...context, ...next}, available);
            await check(mode, (fresh) => verify(fresh, available), {allowRead});
          }
          await writeFile(
            helper,
            helperText.replace('return c > 3', 'return c > 4')
          );
          await refresh(false);
          await writeFile(helper, helperText);
          await refresh(true);
          denied = true;
          await refresh(false);
          denied = false;
          await refresh(true);
        },
        {allowRead}
      );
      function allowRead(path: string) {
        return path !== helper || !denied;
      }
      const report = cli('view.ts');
      assert.equal(report.status, 1, report.stdout + report.stderr);
      assert.match(
        report.stdout,
        /Incompatible attribute value for 'appearance'/
      );
      assert.doesNotMatch(report.stdout, /arrow|modeless/);
      const decorated = original
        .replace(
          'import apply from',
          "import {customElement} from 'lit/decorators.js';\nimport apply from"
        )
        .replace(
          'export { Base };',
          'Base = apply([customElement("x-base")], Base); export { Base };'
        );
      await writeFile(js, decorated);
      await check(mode, (ctx) => verify(ctx, true));
      const direct = original
        .replace('var _Base;\nvar Base = (_Base = class Base', 'class Base')
        .replace('}, _Base.styles = [LitElement.styles], _Base);', '}');
      assert.ok(!direct.includes('_Base'));
      await writeFile(js, direct);
      await check(mode, (ctx) => verify(ctx, true));
      for (const invalid of [
        direct.replace(
          'export { Base };',
          'function replace() {return class Other extends LitElement {}} Base = replace([], Base); export { Base };'
        ),
        direct.replace(
          'export { Base };',
          'if (true) Base = LitElement; export { Base };'
        ),
        original.replace(
          'apply([',
          'class Other extends LitElement {} Base.prototype.constructor = Other; apply(['
        ),
        direct.replace(
          'apply([',
          'class Other extends LitElement {} Base.prototype["constructor"] = Other; apply(['
        ),
        decorated.replace('customElement("x-base")', 'unsupported("x-base")'),
        original.replace('], _Base);', '], LitElement);'),
        original.replace('_Base.styles', '_Base.properties'),
        original.replace('_Base.styles', '_Base'),
        original.replace(
          'export { Base };',
          'Base = replace([], Base); export { Base };'
        ),
        original.replace(
          'export { Base };',
          'if (true) Base = LitElement; export { Base };'
        ),
        original.replace(
          'export { Base };',
          'Base ||= LitElement; export { Base };'
        ),
        original.replaceAll('apply([', 'false && apply(['),
        original
          .replace(
            'var _Base;',
            'var _Base; const Other = class Base extends LitElement { static properties = { arrow: { type: Boolean } } };'
          )
          .replaceAll('Base.prototype,', 'LitElement.prototype,'),
        original
          .replace('var Base =', 'var Other =')
          .replace('export { Base };', 'export { Other as Base };'),
        original.replaceAll('Base.prototype,', 'LitElement.prototype,'),
        original.replace('import apply from', 'import {apply} from'),
        original.replace('var _Base;', 'var _Base; var _Base;'),
      ]) {
        assert.notEqual(invalid, original);
        await writeFile(js, invalid);
        await check(mode, (ctx) => verify(ctx, false));
      }
      const data = sampleManifest('arrow');
      const entry = data.modules[0].declarations[0];
      entry.members = [{kind: 'field', name: 'arrow'}];
      entry.attributes[0].fieldName = 'arrow';
      await writeFile(manifest, JSON.stringify(data));
      const property = 'property({ type: Boolean })';
      for (const enabled of [false, true]) {
        const decorators = enabled
          ? property + ', state()'
          : 'state(), ' + property;
        const stacked = original.replace(property, decorators);
        assert.notEqual(stacked, original);
        await writeFile(js, stacked);
        await check(mode, async ({record, session}) => {
          assert.equal(names(record).includes('arrow'), enabled);
          assert.equal(names(record).includes('modeless'), true);
          const items = await session.complete(file, text.indexOf(' ?a') + 3);
          assert.equal(
            items.some((i) => i.label === 'arrow'),
            enabled
          );
          assert.equal(
            items.some((i) => i.label === 'modeless'),
            true
          );
        });
      }
      await writeFile(js, original);
      await rm(helper);
      await rm(manifest);
      await check(mode, (ctx) => verify(ctx, false));
      await writeFile(manifest, JSON.stringify(data));
      await check(mode, async ({record, session}) => {
        assert.equal(names(record).includes('arrow'), true);
        assert.equal(
          (await session.complete(file, text.indexOf(' ?a') + 3)).some(
            (item) => item.label === 'arrow'
          ),
          false
        );
      });
    }
  );
}

test('named visits through a barrel do not exhaust the file budget before a later direct import', async (t) => {
  const {app, js, file, check} = await setup(t.onTestFinished, {
    installed: true,
  });
  await bundleBase(js);
  const src = join(app, '../node_modules/wide-export');
  await mkdir(src);
  await writeFile(
    join(src, 'package.json'),
    JSON.stringify({
      name: 'wide-export',
      type: 'module',
      exports: {'.': {types: './index.d.ts', default: './index.js'}},
    })
  );
  const aliases = Array.from({length: 520}, (_, i) => 'Example' + i);
  for (const suffix of ['.js', '.d.ts']) {
    await writeFile(
      join(src, 'index' + suffix),
      'export {' + aliases.join(',') + "} from './values.js';"
    );
    await writeFile(
      join(src, 'values' + suffix),
      aliases
        .map((alias) =>
          suffix === '.js'
            ? 'export const ' + alias + ' = true;'
            : 'export declare const ' + alias + ': true;'
        )
        .join('\n')
    );
  }
  const text =
    "import 'wide-export';\nimport 'metadata-kit/cards';\nimport {html} from 'lit';\nhtml`<x-direct app></x-direct>`;";
  await writeFile(file, text);
  await check('lazy', async ({session, record}) => {
    assert.ok(names(record).includes('appearance'));
    assert.ok(
      (await session.complete(file, text.indexOf('app>') + 3)).some(
        (i) => i.label === 'appearance'
      )
    );
  });
});

for (const installed of [false, true]) {
  test(
    'compiler declaration map locates the inherited field in a ' +
      (installed ? 'copied package' : 'linked package'),
    async (t) => {
      const {pkg, declaration, input, check, file} = await setup(
        t.onTestFinished,
        {
          installed,
          declarationMap: true,
        }
      );
      const text = await readFile(declaration, 'utf8');
      assert.match(text, /\/\/# sourceMappingURL=base\.d\.ts\.map\s*$/);
      const data = JSON.parse(await readFile(declaration + '.map', 'utf8'));
      assert.deepEqual(data.sources, ['../src/base.ts']);
      const generated = text.split('\n');
      const line = generated.findIndex((value) => value.includes('variant:'));
      const column = generated[line].indexOf('variant');
      const entry = new SourceMap(data).findEntry(line, column);
      assert.ok('generatedLine' in entry);
      assert.equal(entry.generatedLine, line);
      assert.equal(entry.generatedColumn, column);
      const original = await readFile(join(pkg, 'src/base.ts'), 'utf8');
      assert.equal(
        original
          .split('\n')
          [entry.originalLine].slice(
            entry.originalColumn,
            entry.originalColumn + 7
          ),
        'variant'
      );
      const markup = await input(
        '<x-reexport appearance="compact"></x-reexport>'
      );
      await check('lazy', async ({result, session, view}) => {
        assert.equal(result.fileName, file);
        assert.deepEqual(names(view.byTagName('x-reexport')), ['appearance']);
        const {target} = (await session.definition(
          file,
          markup.indexOf('appearance')
        ))!;
        assert.equal(target.fileName, declaration);
        assert.equal(
          text.slice(
            target.identifierRange!.start,
            target.identifierRange!.end
          ),
          'variant'
        );
      });
    }
  );
}

for (const mode of modes) {
  test(
    mode +
      ' preserves the declaration owner, opaque references and implementation facts',
    async (t) => {
      const {check, js, declaration} = await setup(t.onTestFinished, {
        manifest: true,
        installed: mode === 'eager',
      });
      await check(mode, async ({view, registry, result}) => {
        assert.equal(result.diagnostics.length, 4);
        for (const tag of tags) {
          const record = view.byTagName(tag)!;
          assert.deepEqual(names(record), ['appearance']);
          const copy: WebComponentRecord = JSON.parse(JSON.stringify(record));
          assert.equal(
            resolveAttribute(copy, 'appearance')!.attribute.fieldName,
            'variant'
          );
          const binding = copy.bindingEvidence!.find(
            (b) => b.memberName === 'variant'
          );
          assert.equal(binding!.source, 'implementation');
          assert.equal(binding!.fileName, js);
          assert.equal(binding!.owner, declaration + '#Base');
          assert.equal(
            copy.members.find((m) => m.memberName === 'variant')!.declaration
              .fileName,
            declaration
          );
          assert.deepEqual(
            copy
              .bindingEvidence!.filter((b) => b.status === 'disabled')
              .map((b) => b.memberName)
              .sort(),
            ['hiddenValue', 'pending']
          );
          const type = await registry.memberType(
            record.declarationEvidence.id,
            'variant'
          );
          assert.match(
            await registry.getTypeText(type!.reference),
            /compact.*wide|wide.*compact/
          );
        }
      });
    }
  );

  test(
    mode +
      ' displaces only a field-linked alias, preserving exact JSDoc and canonical selections',
    async (t) => {
      const baseSource = base.replace(
        '  @property({type:',
        '  /** @attr appearance - Choose the style. */\n  @property({type:'
      );
      const {input, check, file, js, declaration} = await setup(
        t.onTestFinished,
        {
          baseSource,
          manifest: true,
        }
      );
      const original = await readFile(declaration, 'utf8');
      const runtime = await readFile(js, 'utf8');
      const text = await input(
        '<x-direct appearance="compact" variant-name="wide"></x-direct><x-direct ></x-direct><x-documented appearance></x-documented>'
      );
      const old = text.indexOf('appearance');
      const fresh = text.indexOf('variant-name');
      const at = text.indexOf(' ></x-direct>') + 1;
      await check(mode, async ({registry, session, record, analyze}) => {
        assert.deepEqual(names(record), ['appearance']);
        await registry.update([
          {
            fileName: js,
            text: runtime.replace("'appearance'", "'variant-name'"),
          },
        ]);
        const next = await analyze();
        assert.deepEqual(names(record), ['appearance']);
        assert.deepEqual(names(next.record), ['variant-name']);
        assert.deepEqual(
          next.result.issues.map((i) => i.range!.start),
          [text.lastIndexOf('appearance')]
        );
        const evidence = next.record.documentationEvidence!.find(
          (e) => e.name === 'appearance'
        );
        assert.equal(
          original.slice(
            evidence!.identifierRange!.start,
            evidence!.identifierRange!.end
          ),
          'appearance'
        );
        for (const i of mode === 'lazy' ? [old, fresh] : [fresh, old]) {
          const hover = await session.hover(file, i + 1);
          const def = await session.definition(file, i + 1);
          if (i === old) {
            assert.equal(hover, undefined);
            assert.equal(def, undefined);
          } else {
            assert.match(hover!.documentation!, /Choose the style/);
            assert.equal(def!.target.fileName, declaration);
            assert.equal(
              original.slice(
                def!.target.identifierRange!.start,
                def!.target.identifierRange!.end
              ),
              'variant'
            );
          }
        }
        const standalone = await session.definition(
          file,
          text.lastIndexOf('appearance') + 1
        );
        assert.match(standalone!.target.fileName, /cards.d.ts$/);
        const labels = (await session.complete(file, at)).map((i) => i.label);
        assert.ok(
          labels.includes('variant-name') && !labels.includes('appearance')
        );
        for (const disabled of ['attribute: false', 'state: true']) {
          await registry.update([
            {
              fileName: js,
              text: runtime.replace("attribute: 'appearance'", disabled),
            },
          ]);
          assert.deepEqual(names((await analyze()).record), []);
        }
        await registry.removeOverlays([js]);
        assert.deepEqual(names((await analyze()).record), ['appearance']);
      });
      await writeFile(js, runtime.replace("'appearance'", "'variant-name'"));
      await check(
        mode,
        async ({result, record}) => {
          assert.deepEqual(names(record), ['variant-name']);
          assert.deepEqual(
            result.diagnostics.map((d) => [d.source, d.range.start]),
            [['no-unknown-attribute', old]]
          );
        },
        {},
        {'no-unknown-attribute': 'warn'}
      );
      assert.equal(await readFile(declaration, 'utf8'), original);
    }
  );

  test(
    mode + ' retains independent CEM evidence without inventing conversion',
    async (t) => {
      const {check, input, js, dist, file, manifest} = await setup(
        t.onTestFinished,
        {
          manifest: true,
        }
      );
      const text = await input(
        '<x-direct appearance="compact"></x-direct><x-direct ></x-direct><x-direct appearance=""></x-direct>'
      );
      const cursor = text.indexOf('appearance') + 1;
      const runtime = await readFile(js, 'utf8');
      const options = {'no-unknown-attribute': 'warn'} as const;
      async function assertFallback(metadata: MetadataOptions = {}) {
        await check(
          mode,
          async ({record, result, session}) => {
            assert.deepEqual(names(record), ['appearance']);
            assert.equal(
              record.bindingEvidence!.find((e) => e.name === 'appearance')!
                .source,
              'manifest'
            );
            assert.ok(
              record.analysis.incomplete & AnalysisCapability.attributes
            );
            assert.equal(
              record.declaration.members!.find((m) => m.name === 'variant')!
                .description,
              'Display mode'
            );
            assert.equal(result.diagnostics.length, 0);
            assert.ok(
              result.issues.some(
                (i) => i.code === 'attribute-conversion-unavailable'
              )
            );
            assert.match(
              (await session.hover(file, cursor))!.detail!,
              /Property .variant/
            );
            assert.ok(await session.definition(file, cursor));
            assert.deepEqual(
              await session.complete(file, text.lastIndexOf('""') + 1),
              []
            );
          },
          metadata,
          options
        );
      }
      await assertFallback({allowRead: (file) => file !== js});
      for (const replacement of [
        'export class Base {}',
        'export class Base {static properties={variant:options};}',
        'export class Base {static properties={...options};}',
        'export {Base} from "./base.js";',
        '__esDecorate([],{});',
        '@property()',
        'x'.repeat(1048577),
        runtime + ' const broken = ;',
        runtime.replace('lit/decorators.js', 'lookalike'),
        runtime.replaceAll('__decorate', 'myDecorate'),
        runtime.replace('Base.prototype', 'Other.prototype'),
        runtime.replace('property({', 'fake({'),
        runtime.replace(
          '__decorate([',
          'function inner(property){__decorate(['
        ) + '}',
      ]) {
        await writeFile(js, replacement);
        await assertFallback();
      }
      await writeFile(
        js,
        runtime.replace('type: String', 'type: String, converter: unknown')
      );
      await check(mode, async ({record, result, session}) => {
        assert.deepEqual(names(record), ['appearance']);
        assert.ok(
          result.issues.some(
            (i) => i.code === 'attribute-conversion-unavailable'
          )
        );
        assert.equal(
          record.analysis.incomplete & AnalysisCapability.attributes,
          0
        );
        assert.ok(await session.definition(file, cursor));
        assert.deepEqual(
          await session.complete(file, text.lastIndexOf('""') + 1),
          []
        );
      });
      await writeFile(
        js,
        runtime.replace("attribute: 'appearance'", "attribute: 'renamed'")
      );
      await check(mode, async ({record}) =>
        assert.deepEqual(names(record), ['renamed'])
      );
      for (const name of ['base', 'index', 'extra', 'cards'])
        await rm(join(dist, name + '.js'));
      await check(
        mode,
        async ({record, session, result, registry, analyze}) => {
          assert.deepEqual(names(record), ['appearance']);
          assert.equal(record.bindingEvidence![0].source, 'manifest');
          assert.ok(record.analysis.incomplete & AnalysisCapability.attributes);
          assert.ok(
            result.issues.some(
              (i) => i.code === 'attribute-conversion-unavailable'
            )
          );
          const hover = await session.hover(file, cursor);
          assert.match(hover!.detail!, /Property .variant.*wide/);
          assert.equal(hover!.typeText, undefined);
          assert.deepEqual(
            await session.complete(file, text.lastIndexOf('""') + 1),
            []
          );
          await registry.update([
            {
              fileName: manifest,
              text: JSON.stringify(sampleManifest('replacement')),
            },
          ]);
          assert.deepEqual(names((await analyze()).record), ['replacement']);
        }
      );
    }
  );
}

for (const [option, alias] of [
  ['@property()', 'readonly'],
  ['@property({attribute:true})', 'readonly'],
  ["@property({attribute:'isReadOnly'})", 'isReadOnly'],
  ['', undefined],
]) {
  test('compiled readOnly ' + (option || 'negative control'), async (t) => {
    const baseSource = base.replace(
      '  plain',
      '  ' + option + ' readOnly = false;\n  plain'
    );
    const {input, check, file} = await setup(t.onTestFinished, {baseSource});
    const text = await input(
      '<x-direct ></x-direct><x-direct isReadOnly></x-direct><x-direct readonly></x-direct>'
    );
    for (const mode of modes)
      await check(mode, async ({record, registry, session}) => {
        const labels = (
          await session.complete(file, text.indexOf(' ></x-direct>') + 1)
        ).map((i) => i.label);
        for (const candidate of ['readOnly', 'readonly', 'isReadOnly']) {
          assert.equal(labels.includes(candidate), alias === candidate);
          assert.equal(
            resolveAttribute(record, candidate)?.attribute.fieldName,
            alias === candidate ? 'readOnly' : undefined
          );
        }
        if (alias) {
          const definition = await session.definition(
            file,
            text.indexOf(alias) + 1
          );
          assert.ok(definition && 'id' in definition.target);
          assert.equal(definition.target.id.endsWith('.readOnly'), true);
        }
        assert.equal(
          (await registry.memberType(
            record.declarationEvidence.id,
            'readOnly'
          ))!.text,
          'boolean'
        );
      });
  });
}

test('a large CEM supplies an alias and a replacement invalidates it', async (t) => {
  const {check, manifest, file, input} = await setup(t.onTestFinished, {
    installed: true,
    runtime: false,
    manifest: true,
  });
  const padding = ' '.repeat(8 * 1024 * 1024);
  function contents(name: string, extra = '') {
    return JSON.stringify(sampleManifest(name)) + padding + extra;
  }

  await writeFile(manifest, contents('appearance'));
  const text = await input('<x-direct app></x-direct>');
  for (const mode of modes) {
    await writeFile(manifest, contents('appearance'));
    await check(mode, async ({record, registry, session, analyze}) => {
      assert.deepEqual(names(record), ['appearance']);
      assert.equal(record.bindingEvidence![0].source, 'manifest');
      assert.ok(
        (await session.complete(file, text.indexOf('app>') + 3)).some(
          ({label}) => label === 'appearance'
        )
      );
      await writeFile(manifest, contents('replacement', ' '));
      await registry.update([]);
      assert.deepEqual(names((await analyze()).record), ['replacement']);
    });
  }
});

test('local CEM validation cannot add fields, execute code or follow escaping paths', async (t) => {
  const {check, manifest, pkg, dist, js} = await setup(t.onTestFinished, {
    runtime: false,
    manifest: true,
  });
  const sample = sampleManifest();
  const model = sample.modules[0].declarations[0];
  model.attributes.push({name: 'injected', fieldName: 'invented'});
  model.members.push({kind: 'field', name: 'invented', attribute: 'injected'});
  const safe = JSON.stringify(sample);
  const clean = async ({record}: Pick<CheckContext, 'record'>) => {
    assert.deepEqual(names(record), []);
    assert.equal(
      record.declaration.members!.some((m) => m.name === 'invented'),
      false
    );
  };
  for (const body of [
    '{',
    'null',
    JSON.stringify({...sample, schemaVersion: '9'}),
    safe + ' '.repeat(1048576) + '{',
  ]) {
    await writeFile(manifest, body);
    await check('lazy', clean);
  }
  await rm(manifest);
  await check('lazy', clean);
  await writeFile(manifest, safe);
  const escape = join(pkg, '../outside.json');
  await writeFile(escape, safe);
  await symlink(escape, join(dist, 'escape.json'));
  for (const path of [
    'https://example.invalid/a.json',
    '../outside.json',
    'dist/escape.json',
    'file:///outside.json',
  ]) {
    await check('lazy', clean, {manifests: {'metadata-kit': path}});
  }
  await rename(manifest, join(pkg, 'explicit.json'));
  await check(
    'eager',
    async ({record}) => {
      assert.deepEqual(names(record), ['appearance']);
      assert.equal(
        record.members.some((m) => m.memberName === 'invented'),
        false
      );
    },
    {manifests: {'metadata-kit': 'explicit.json'}}
  );
  await writeFile(js, "throw new Error('never execute');");
});

test('different runtime path follows the selected export and base, ignoring adjacent files and mapped authoring changes', async (t) => {
  const {check, pkg, dist, js} = await setup(t.onTestFinished);
  const path = join(pkg, 'package.json');
  const meta: {
    exports: Record<
      string,
      {import?: string; default?: string; require?: string}
    >;
  } = JSON.parse(await readFile(path, 'utf8'));
  await cp(dist, join(pkg, 'production'), {recursive: true});
  for (const [key, entry] of Object.entries(meta.exports)) {
    const name = key === '.' ? 'index' : 'cards';
    entry.import = './production/' + name + '.js';
    delete entry.default;
    entry.require = './dist/' + name + '.js';
  }
  await writeFile(path, JSON.stringify(meta));
  await writeFile(
    join(pkg, 'base.ts'),
    base.replace('appearance', 'source-only')
  );
  await writeFile(
    js,
    (await readFile(js, 'utf8')).replace('appearance', 'wrong-branch')
  );
  for (const mode of modes)
    await check(mode, async ({view}) => {
      for (const tag of tags)
        assert.deepEqual(names(view.byTagName(tag)), ['appearance']);
    });
});

test('supplementary converter identity follows each lexical use', async (t) => {
  const constructors = ['Number', 'String', 'Boolean', 'Array', 'Object'];
  const aliases = ['appearance', 'tone', 'enabled', 'items', 'options'];
  const baseSource = `import {LitElement} from 'lit';
import {property} from 'lit/decorators.js';
export class Base extends LitElement {
  @property({type: String}) control: 'compact' | 'wide' = 'wide';
  static {
    ${constructors.map((name) => `const ${name} = class {};`).join('\n    ')}
    this.properties = {
      variant: {type: Number, attribute: 'appearance'},
      tone: {type: String},
      enabled: {type: Boolean},
      items: {type: Array},
      options: {type: Object},
    };
  }
  variant: 'compact' | 'wide' = 'wide';
  tone: 'compact' | 'wide' = 'wide';
  enabled = false;
  items: string[] = [];
  options = {};
}`;
  const {check, input, file} = await setup(t.onTestFinished, {baseSource});
  const text = await input(
    '<x-direct appearance="compact" tone="compact" enabled="true" items="[]" options="{}" control="compact" .variant=${"bad"}></x-direct>'
  );
  for (const mode of modes) {
    await check(mode, async ({record, result, session}) => {
      assert.deepEqual(names(record).sort(), [...aliases, 'control'].sort());
      assert.equal(
        record.analysis.incomplete & AnalysisCapability.attributes,
        0
      );
      const typeOf = (member: string) =>
        record
          .memberConfigurations!.find((config) => config.memberName === member)!
          .options.find((option) => option.name === 'type')!.value;
      for (const member of ['variant', ...aliases.slice(1)]) {
        assert.deepEqual(typeOf(member), {kind: 'unresolved'}, member);
      }

      assert.deepEqual(typeOf('control'), {kind: 'reference', name: 'String'});
      assert.deepEqual(
        result.issues.map((issue) => [issue.code, issue.range!.start]),
        aliases.map((alias) => [
          'attribute-conversion-unavailable',
          text.indexOf(alias + '='),
        ])
      );
      assert.deepEqual(
        result.diagnostics.map((item) => item.source),
        ['no-incompatible-type-binding']
      );
      assert.match(result.diagnostics[0].message, /"bad"/);
      const values = async (name: string) => {
        const prefix = name + '="';
        const items = await session.complete(
          file,
          text.indexOf(prefix) + prefix.length
        );
        return items.map((item) => item.label).sort();
      };

      assert.deepEqual(await values('tone'), []);
      assert.deepEqual(await values('control'), ['compact', 'wide']);
      assert.ok(await session.definition(file, text.indexOf('appearance') + 1));
    });
  }
});

test('an imported alias cannot establish a built-in conversion', async (t) => {
  const {check, js} = await setup(t.onTestFinished);
  const runtime = await readFile(js, 'utf8');
  await writeFile(js, `import {LitElement as String} from 'lit';\n${runtime}`);

  for (const mode of modes) {
    await check(mode, async ({record, result}) => {
      assert.deepEqual(names(record), ['appearance']);
      assert.deepEqual(
        result.issues.map((issue) => issue.code),
        Array(4).fill('attribute-conversion-unavailable')
      );
    });
  }
});

test('static maps, observed accessors, alias imports and converter-dependent operations', async (t) => {
  const baseSource = base
    .replace('{property, state}', '{property as prop, state}')
    .replaceAll('@property', '@prop')
    .replace(
      '  plain',
      `
  static properties = {enabled: {type: Boolean, reflect:true}, locked: {attribute:'public-locked'}};
  static get observedAttributes(){return ['observed-name','plain'];}
  get observedName(){return 'hello';}
  readonly locked='yes';
  enabled=true;
  private internal=true;
  render(){this.dispatchEvent(new Event('private-change'));}
  plain`
    );
  const {check, file, input} = await setup(t.onTestFinished, {baseSource});
  const text = await input(
    '<x-direct appearance=""></x-direct><x-direct ?ena></x-direct><x-direct ></x-direct>'
  );
  for (const mode of modes)
    await check(mode, async ({session, record}) => {
      assert.deepEqual(names(record).sort(), [
        'appearance',
        'enabled',
        'observed-name',
        'public-locked',
      ]);
      assert.ok(!record.eventDispatches?.length);
      const reflection = record
        .memberConfigurations!.find((c) => c.memberName === 'enabled')!
        .options.find((o) => o.name === 'reflect')!.value;
      assert.equal(reflection.kind, 'literal');
      assert.ok(reflection.value);
      const values = await session.complete(file, text.indexOf('""') + 1);
      assert.deepEqual(values.map((v) => v.label).sort(), ['compact', 'wide']);
      const toggles = await session.complete(file, text.indexOf('?ena') + 4);
      assert.ok(toggles.some((i) => i.label === 'enabled'));
      assert.ok(!toggles.some((i) => i.label === 'appearance'));
    });
});

test('colliding names are withheld independently of verified names', async (t) => {
  const baseSource = base.replace(
    '  plain',
    "  @property({attribute:'appearance'}) choice = ''; @property() count = 0;\n  plain"
  );
  const {check} = await setup(t.onTestFinished, {baseSource});
  for (const mode of modes)
    await check(mode, async ({record}) => {
      assert.deepEqual(names(record), ['count']);
      assert.ok(record.analysis.incomplete & AnalysisCapability.attributes);
    });
});
