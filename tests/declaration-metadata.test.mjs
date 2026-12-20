import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SourceMap} from 'node:module';
import {spawnSync} from 'node:child_process';
import {
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
  symlink,
  rename,
  cp,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {
  base,
  fixture,
  sampleManifest,
} from './fixtures/declaration-metadata.mjs';
import {
  AnalysisCapability,
  createRegistrySession,
  createTemplateAnalysisSession,
  resolveAttribute,
} from '../packages/analyzer-core/dist/index.js';

const tags = ['x-direct', 'x-mixed', 'x-reexport'];
const modes = ['lazy', 'eager'];

async function setup(t, options = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lit-built-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const app = await fixture(root, options);
  const pkg = join(
    root,
    options.installed ? 'node_modules/metadata-kit' : 'library'
  );
  const dist = join(pkg, 'dist');
  const file = join(app, 'view.ts');
  const source = await readFile(file, 'utf8');
  const js = join(dist, 'base.js');
  const manifest = join(pkg, 'custom-elements.json');
  const declaration = join(dist, 'base.d.ts');
  const input = async (markup) => {
    const text = source.slice(0, source.indexOf('html`') + 5) + markup + '`;';
    await writeFile(file, text);
    return text;
  };
  function cli(...files) {
    return spawnSync(
      process.execPath,
      [
        resolve('packages/analyzer-cli/dist/bin.js'),
        '--format',
        'list',
        '--no-color',
        ...files,
      ],
      {cwd: app, encoding: 'utf8'}
    );
  }
  async function check(mode, operation, metadata = {}, rules = {}) {
    const registry = await createRegistrySession({
      mode: 'consumer',
      currentDirectory: app,
      configFileName: join(app, 'tsconfig.json'),
      eagerness: mode,
      metadata,
    });
    try {
      const session = createTemplateAnalysisSession(registry, {rules});
      const analyze = async () => {
        const result = await session.analyzeFile(file);
        const view = registry.current();
        return {view, record: view.byTagName('x-direct'), result};
      };
      return await operation({
        ...(await analyze()),
        registry,
        session,
        analyze,
      });
    } finally {
      await registry.dispose();
    }
  }
  return {app, pkg, dist, js, declaration, manifest, file, input, check, cli};
}

function names(record) {
  return record.declaration.attributes.map((a) => a.name);
}

for (const installed of [false, true]) {
  test(
    'compiler declaration map locates the inherited field in a ' +
      (installed ? 'copied package' : 'linked package'),
    async (t) => {
      const {pkg, declaration, input, check, file} = await setup(t, {
        installed,
        declarationMap: true,
      });
      const text = await readFile(declaration, 'utf8');
      assert.match(text, /\/\/# sourceMappingURL=base\.d\.ts\.map\s*$/);
      const data = JSON.parse(await readFile(declaration + '.map', 'utf8'));
      assert.deepEqual(data.sources, ['../src/base.ts']);
      const generated = text.split('\n');
      const line = generated.findIndex((value) => value.includes('variant:'));
      const column = generated[line].indexOf('variant');
      const entry = new SourceMap(data).findEntry(line, column);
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
        const {target} = await session.definition(
          file,
          markup.indexOf('appearance')
        );
        assert.equal(target.fileName, declaration);
        assert.equal(
          text.slice(target.identifierRange.start, target.identifierRange.end),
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
      const {check, js, declaration} = await setup(t, {
        manifest: true,
        installed: mode === 'eager',
      });
      await check(mode, async ({view, registry, result}) => {
        assert.equal(result.diagnostics.length, 4);
        for (const tag of tags) {
          const record = view.byTagName(tag);
          assert.deepEqual(names(record), ['appearance']);
          const copy = JSON.parse(JSON.stringify(record));
          assert.equal(
            resolveAttribute(copy, 'appearance').attribute.fieldName,
            'variant'
          );
          const binding = copy.bindingEvidence.find(
            (b) => b.memberName === 'variant'
          );
          assert.equal(binding.source, 'implementation');
          assert.equal(binding.fileName, js);
          assert.equal(binding.owner, declaration + '#Base');
          assert.equal(
            copy.members.find((m) => m.memberName === 'variant').declaration
              .fileName,
            declaration
          );
          assert.deepEqual(
            copy.bindingEvidence
              .filter((b) => b.status === 'disabled')
              .map((b) => b.memberName)
              .sort(),
            ['hiddenValue', 'pending']
          );
          const type = await registry.memberType(
            record.declarationEvidence.id,
            'variant'
          );
          assert.match(
            await registry.getTypeText(type.reference),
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
      const {input, check, file, js, declaration} = await setup(t, {
        baseSource,
        manifest: true,
      });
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
          next.result.issues.map((i) => i.range.start),
          [text.lastIndexOf('appearance')]
        );
        const evidence = next.record.documentationEvidence.find(
          (e) => e.name === 'appearance'
        );
        assert.equal(
          original.slice(
            evidence.identifierRange.start,
            evidence.identifierRange.end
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
            assert.match(hover.documentation, /Choose the style/);
            assert.equal(def.target.fileName, declaration);
            assert.equal(
              original.slice(
                def.target.identifierRange.start,
                def.target.identifierRange.end
              ),
              'variant'
            );
          }
        }
        const standalone = await session.definition(
          file,
          text.lastIndexOf('appearance') + 1
        );
        assert.match(standalone.target.fileName, /cards.d.ts$/);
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
    mode +
      ' distinguishes CEM absence from blocked verification and preserves unknown conversion',
    async (t) => {
      const {check, input, js, dist, file, manifest} = await setup(t, {
        manifest: true,
      });
      const text = await input(
        '<x-direct appearance="compact"></x-direct><x-direct ></x-direct><x-direct appearance=""></x-direct>'
      );
      const cursor = text.indexOf('appearance') + 1;
      const runtime = await readFile(js, 'utf8');
      const options = {'no-unknown-attribute': 'warn'};
      async function assertBlocked(metadata = {}) {
        await check(
          mode,
          async ({record, result, session}) => {
            assert.deepEqual(names(record), []);
            assert.ok(
              record.analysis.incomplete & AnalysisCapability.attributes
            );
            assert.equal(
              record.declaration.members.find((m) => m.name === 'variant')
                .description,
              'Display mode'
            );
            assert.equal(result.diagnostics.length, 0);
            assert.ok(
              result.issues.some((i) => i.code === 'unknown-template-member')
            );
            assert.equal(await session.hover(file, cursor), undefined);
            assert.equal(await session.definition(file, cursor), undefined);
          },
          metadata,
          options
        );
      }
      await assertBlocked({allowRead: (file) => file !== js});
      for (const replacement of [
        'export class Base {}',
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
        await assertBlocked();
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
          assert.equal(record.bindingEvidence[0].source, 'manifest');
          assert.ok(record.analysis.incomplete & AnalysisCapability.attributes);
          assert.ok(
            result.issues.some(
              (i) => i.code === 'attribute-conversion-unavailable'
            )
          );
          const hover = await session.hover(file, cursor);
          assert.match(hover.detail, /Property .variant.*wide/);
          assert.equal(hover.typeText, undefined);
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
    const {input, check, file} = await setup(t, {baseSource});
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
        if (alias)
          assert.equal(
            (
              await session.definition(file, text.indexOf(alias) + 1)
            ).target.id.endsWith('.readOnly'),
            true
          );
        assert.equal(
          (await registry.memberType(record.declarationEvidence.id, 'readOnly'))
            .text,
          'boolean'
        );
      });
  });
}

test('local CEM validation cannot add fields, execute code or follow escaping paths', async (t) => {
  const {check, manifest, pkg, dist, js} = await setup(t, {
    runtime: false,
    manifest: true,
  });
  const sample = sampleManifest();
  const model = sample.modules[0].declarations[0];
  model.attributes.push({name: 'injected', fieldName: 'invented'});
  model.members.push({kind: 'field', name: 'invented', attribute: 'injected'});
  const safe = JSON.stringify(sample);
  const clean = async ({record}) => {
    assert.deepEqual(names(record), []);
    assert.equal(
      record.declaration.members.some((m) => m.name === 'invented'),
      false
    );
  };
  for (const body of [
    '{',
    'null',
    JSON.stringify({...sample, schemaVersion: '9'}),
    safe + ' '.repeat(1048576),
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
  const {check, pkg, dist, js} = await setup(t);
  const path = join(pkg, 'package.json');
  const meta = JSON.parse(await readFile(path, 'utf8'));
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
  const {check, input, file} = await setup(t, {baseSource});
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
      const typeOf = (member) =>
        record.memberConfigurations
          .find((config) => config.memberName === member)
          .options.find((option) => option.name === 'type').value;
      for (const member of ['variant', ...aliases.slice(1)]) {
        assert.deepEqual(typeOf(member), {kind: 'unresolved'}, member);
      }

      assert.deepEqual(typeOf('control'), {kind: 'reference', name: 'String'});
      assert.deepEqual(
        result.issues.map((issue) => [issue.code, issue.range.start]),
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
      const values = async (name) => {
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
  const {check, js} = await setup(t);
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
  const {check, file, input} = await setup(t, {baseSource});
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
      assert.ok(
        record.memberConfigurations
          .find((c) => c.memberName === 'enabled')
          .options.find((o) => o.name === 'reflect').value.value
      );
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
  const {check} = await setup(t, {baseSource});
  for (const mode of modes)
    await check(mode, async ({record}) => {
      assert.deepEqual(names(record), ['count']);
      assert.ok(record.analysis.incomplete & AnalysisCapability.attributes);
    });
});

test('CLI retains the selected files, checker failures and incomplete coverage independently', async (t) => {
  const {check, app, cli, js, file, input} = await setup(t, {
    count: 2,
    manifest: true,
  });
  const source = await input('<x-direct appearance="bad"></x-direct>');
  const second = join(app, 'view1.ts');
  await writeFile(second, source);
  await check('lazy', async ({result}) => {
    assert.equal(result.diagnostics[0].source, 'no-incompatible-type-binding');
    assert.equal(
      result.diagnostics[0].range.start,
      source.indexOf('appearance')
    );
  });
  const first = cli('view.ts', 'view1.ts');
  assert.equal(first.status, 1);
  assert.match(first.stdout, /Checked 2 files. 2 errors/);
  assert.equal(first.stdout, cli('view1.ts', 'view.ts').stdout);
  await writeFile(js, 'export class Base {}');
  const uncertain = cli('view.ts');
  assert.equal(uncertain.status, 0);
  assert.match(uncertain.stdout, /Incomplete coverage/);
  assert.doesNotMatch(uncertain.stdout, /no-unknown-attribute/);
  await writeFile(
    file,
    source.replace('appearance=', '.variant=${"bad"} appearance=')
  );
  const partial = cli('view.ts');
  assert.equal(partial.status, 1);
  assert.match(partial.stdout, /Incomplete coverage/);
  assert.match(partial.stdout, /no-incompatible-type-binding/);
  assert.equal(cli('missing.ts').status, 2);
});

test('disk misses, redirection and failed validations agree with a new project', async (t) => {
  const {check, manifest, dist, js, pkg, declaration} = await setup(t, {
    manifest: true,
  });
  const original = await readFile(declaration, 'utf8');
  const packageFile = join(pkg, 'package.json');
  const info = JSON.parse(await readFile(packageFile, 'utf8'));
  const files = new Map(
    await Promise.all(
      ['base', 'cards', 'index', 'extra'].map(async (n) => [
        n,
        await readFile(join(dist, n + '.js'), 'utf8'),
      ])
    )
  );
  for (const name of files.keys()) await rm(join(dist, name + '.js'));
  await rm(manifest);
  await check('lazy', async ({registry, analyze, record}) => {
    assert.deepEqual(names(record), []);
    async function refresh(expected) {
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
      files.get('base').replace('appearance', 'alternate')
    );
    for (const entry of Object.values(info.exports))
      entry.default = entry.default.replace('dist', 'alternate');
    await writeFile(packageFile, JSON.stringify(info));
    await refresh(['alternate']);
    assert.deepEqual(names(stable.byTagName('x-direct')), ['appearance']);
    assert.equal(await readFile(declaration, 'utf8'), original);
  });
});

test('registration, documented events and an independent subclass override survive without a type map', async (t) => {
  const {check, dist, js} = await setup(t, {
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
        record.declaration.events.find((e) => e.name === 'reset').description,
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
  const {app, pkg, dist, check, file} = await setup(t, {installed: true});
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
      assert.ok(view.byTagName('x-mixed').analysis.incomplete);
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
                inheritedFrom: {module: 'dist/base.js', name: 'Base'},
              },
            ],
          },
        ],
      },
    ],
  };
  const {check, manifest: path} = await setup(t, {runtime: false, manifest});
  await check('lazy', async ({record}) =>
    assert.deepEqual(names(record), ['appearance'])
  );
  manifest.modules[0].declarations[0].attributes[0].inheritedFrom.package =
    'unrelated';
  await writeFile(path, JSON.stringify(manifest));
  await check('lazy', async ({record}) => assert.deepEqual(names(record), []));
});

test('same installed selection with stale field documentation and a rebuilt alias', async (t) => {
  const {check, input, app, js, cli} = await setup(t, {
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
  const {check, js, pkg, declaration, file, input} = await setup(t, {
    manifest,
    baseSource,
  });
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
      assert.equal(def.target.fileName, declaration);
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
  await check('lazy', async ({record}) => assert.deepEqual(names(record), []));
});

test('blocked metadata access can recover without a source or declaration edit', async (t) => {
  const {check, js} = await setup(t, {manifest: true});
  let denied = true;
  await check(
    'lazy',
    async ({registry, analyze, record}) => {
      assert.deepEqual(names(record), []);
      denied = false;
      await registry.update([]);
      const current = (await analyze()).record;
      assert.deepEqual(names(current), ['appearance']);
      assert.equal(current.analysis.incomplete, 0);
      denied = true;
      await registry.update([]);
      assert.deepEqual(names((await analyze()).record), []);
      assert.deepEqual(names(current), ['appearance']);
    },
    {allowRead: (path) => path !== js || !denied}
  );
});

test('consumer export and local non-exported declaring base must both match', async (t) => {
  const {check, dist, js, declaration} = await setup(t);
  const dts = join(dist, 'cards.d.ts');
  const runtime = join(dist, 'cards.js');
  const combined = async (file, owner) => {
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
        record.members.find((m) => m.memberName === 'variant').declaration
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
  const {check, pkg, dist, js} = await setup(t, {manifest: true});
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
  const {check, js} = await setup(t, {manifest: true});
  let cancel;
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
      const {js, check, input} = await setup(t);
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
            record.memberConfigurations.map((c) => [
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
        const module = {
          kind: 'javascript-module',
          path: 'dist/cards.js',
          declarations: [{name: 'Direct', kind: 'class'}],
        };
        manifest.modules.push(module);
        if (kind === 'tag')
          Object.assign(module.declarations[0], {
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
        } = await setup(t, {runtime: kind === 'bootstrap', manifest});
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
            record.members.find((m) => m.memberName === 'variant').declaration
              .fileName,
            declaration
          );
          const type = await registry.memberType(
            record.declarationEvidence.id,
            'variant'
          );
          assert.match(
            await registry.getTypeText(type.reference),
            /compact.*wide|wide.*compact/
          );
          if (kind === 'bootstrap') {
            // A stale manifest must not restore a registration removed from JS.
            Object.assign(module.declarations[0], {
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
      } = await setup(t, {runtime: false, manifest});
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
        for (const setting of ['warn', 'off'])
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
              assert.match(hover.documentation, /Standalone only/);
              assert.equal(hover.typeText, undefined);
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
      const {check, input, file} = await setup(t, {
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
              record.documentationEvidence.some((e) => e.name === 'appearance')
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
