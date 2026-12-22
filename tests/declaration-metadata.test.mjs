import assert from 'node:assert/strict';
import {
  appearances,
  buttonExample,
  installBundledMixin,
  thumbnailExample,
} from './fixtures/bundled-mixin.mjs';
import {
  actionExample,
  actionAttributes,
  actionVariants,
  mapsExample,
  installInheritedStatics,
} from './fixtures/inherited-statics.mjs';
import {test} from 'node:test';
import {API} from 'typescript/async';
import {SourceMap} from 'node:module';
import {spawnSync} from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  truncate,
  writeFile,
  symlink,
  rename,
  cp,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {
  base,
  bundleBase,
  fixture,
  sampleManifest,
  separateBase,
  baseSpecifier,
} from './fixtures/declaration-metadata.mjs';
import {
  AnalysisCapability,
  createRegistrySession,
  createTemplateAnalysisSession,
  resolveAttribute,
} from '../packages/analyzer-core/dist/index.js';
import {collectManifestDocumentation} from '../packages/cem-analyzer-ts7/dist/embedded.js';
import {TemplateLanguages} from '../packages/analyzer-core/dist/template/language.js';
import {StartupDocumentation} from '../packages/analyzer-core/dist/server/startup-documentation.js';
import {TemplateAnalysisSessionImpl} from '../packages/analyzer-core/dist/template/analysis.js';

const tags = ['x-direct', 'x-mixed', 'x-reexport'];
const modes = ['lazy', 'eager'];

test('startup manifests follow the selected consumer routes and reject obsolete bytes', async (t) => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), 'lit-startup-routes-'))
  );
  t.after(() => rm(root, {recursive: true, force: true}));
  const manifest = sampleManifest();
  manifest.modules.push(
    {
      kind: 'javascript-module',
      path: 'dist/cards.js',
      declarations: [
        {
          kind: 'class',
          name: 'Direct',
          tagName: 'x-direct',
          superclass: {module: 'dist/base.js', name: 'Base'},
        },
      ],
    },
    {
      kind: 'javascript-module',
      path: 'dist/index.js',
      exports: [
        {
          kind: 'js',
          name: 'Direct',
          declaration: {module: 'dist/cards.js', name: 'Direct'},
        },
      ],
    },
    {
      kind: 'javascript-module',
      path: 'dist/unused.js',
      declarations: [{kind: 'class', name: 'Unused', tagName: 'x-unused'}],
    }
  );
  const app = await fixture(root, {installed: true, manifest, peer: true});
  const config = join(app, 'tsconfig.json');
  const file = join(app, 'view.ts');
  const input = join(root, 'node_modules/metadata-kit/custom-elements.json');
  const packageFile = join(root, 'node_modules/metadata-kit/package.json');
  // Both runtime imports reach the same class. The type-only package and
  // sibling module cannot contribute a tag.
  const source =
    "import {html} from 'lit'; import 'metadata-kit'; import 'metadata-kit/cards'; import type {Peer} from 'metadata-peer'; html`<x-direct app></x-direct>`;";
  await writeFile(file, source);
  const api = new API({cwd: app, runExternalCode: false});
  try {
    const snapshot = await api.createSnapshot({
      openProjects: [config],
      openFiles: [file],
      ensurePrograms: true,
    });
    try {
      const project = snapshot.getConfiguredProject(config);
      assert.ok(project);
      const data = await collectManifestDocumentation(project, file, new Map());
      assert.ok(data?.current());
      assert.deepEqual(
        data.documentation.map(({tags}) => tags),
        [['x-direct']]
      );
      assert.equal(data.documentation[0].attributes[0].name, 'appearance');
      assert.ok(data.metadataFiles.includes(input));
      assert.ok(data.resolutionFiles.includes(packageFile));
      assert.ok(
        data.metadataFiles.every((name) => !name.includes('metadata-peer'))
      );
      assert.equal(
        await collectManifestDocumentation(project, file, new Map(), {}, data),
        data
      );
      const revokedAccess = await collectManifestDocumentation(
        project,
        file,
        new Map(),
        {allowRead: () => false},
        data
      );
      assert.equal(revokedAccess, undefined);

      const replacement = JSON.stringify(manifest).replace(
        'appearance',
        'new-appear'
      );
      const savedOverlay = new Map([[input, JSON.stringify(manifest)]]);
      const matched = await collectManifestDocumentation(
        project,
        file,
        savedOverlay
      );
      assert.equal(matched.current(savedOverlay), true);
      const startupOptions = {
        acquired: {
          project,
          snapshot,
          scope: [file],
          metadataOverlays: savedOverlay,
        },
        files: new Map([[file, root]]),
        active: () => true,
        beforeDiscovery: () => true,
        announce: () => true,
      };
      const styles = new StartupDocumentation({
        ...startupOptions,
        languages: new TemplateLanguages({scssTemplateTags: ['html']}),
      });
      try {
        assert.equal(
          await styles.query(
            file,
            source.indexOf('app>') + 3,
            'completion',
            new AbortController().signal
          ),
          undefined
        );
        assert.equal(styles.forFile(project, file)?.records.length, 1);
      } finally {
        await styles.dispose();
      }
      const startup = new StartupDocumentation(startupOptions);
      try {
        const early = await startup.query(
          file,
          source.indexOf('app>') + 'app'.length,
          'completion',
          new AbortController().signal
        );
        assert.ok(early?.items.some(({label}) => label === 'appearance'));
        assert.equal(startup.forFile(project, file)?.records.length, 1);
        const next = join(root, 'replacement.json');
        await writeFile(next, replacement);
        await rename(next, input);
        assert.equal(early.current(), false);
        assert.equal(startup.forFile(project, file), undefined);
      } finally {
        await startup.dispose();
      }
      assert.equal(data.current(), false);
      assert.equal(matched.current(savedOverlay), false);
      const revoked = await collectManifestDocumentation(
        project,
        file,
        savedOverlay,
        {},
        matched
      );
      assert.deepEqual(revoked.documentation, []);
      const refreshed = await collectManifestDocumentation(
        project,
        file,
        new Map(),
        {},
        data
      );
      assert.equal(refreshed.documentation[0].attributes[0].name, 'new-appear');

      const dirty = await collectManifestDocumentation(
        project,
        file,
        new Map([[input, JSON.stringify(manifest)]])
      );
      assert.deepEqual(dirty.documentation, []);
      const denied = await collectManifestDocumentation(
        project,
        file,
        new Map(),
        {allowRead: (path) => path !== input}
      );
      assert.deepEqual(denied.documentation, []);
    } finally {
      await snapshot.dispose();
    }
  } finally {
    await api.close();
  }
});

for (const documented of [false, true]) {
  test(`retains CEM event prose under the unknown-event rule only when the event is eligible (${documented ? 'documented' : 'open'} coverage)`, async (t) => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'lit-cem-event-'))
    );
    t.after(() => rm(root, {recursive: true, force: true}));
    const manifest = sampleManifest();
    manifest.modules[0].declarations[0].events = [
      {name: 'opened', description: 'Inherited opening event.'},
    ];
    const ancestor = {module: 'dist/base.js', name: 'Base'};
    manifest.modules.push(
      {
        kind: 'javascript-module',
        path: 'dist/cards.js',
        declarations: [
          {
            kind: 'class',
            name: 'Direct',
            tagName: 'x-direct',
            superclass: ancestor,
            cssProperties: [
              {name: '--manifest-accent', description: 'Accent from CEM'},
              {
                name: '--manifest-ghost',
                inheritedFrom: {module: 'dist/other.js', name: 'Base'},
              },
            ],
            cssParts: [{name: 'another'}],
            events: [
              {
                name: 'opened',
                description: 'Copied opening event.',
                inheritedFrom: ancestor,
              },
              {
                name: 'unrelatedEvent',
                inheritedFrom: {module: 'dist/other.js', name: 'Base'},
              },
              {
                name: 'missingEvent',
                inheritedFrom: {module: 'dist/missing.js', name: 'Base'},
              },
              {
                name: 'externalEvent',
                inheritedFrom: {...ancestor, package: 'another-kit'},
              },
            ],
          },
        ],
      },
      {
        kind: 'javascript-module',
        path: 'dist/other.js',
        declarations: [{kind: 'class', name: 'Base'}],
      }
    );
    const app = await fixture(root, {
      installed: true,
      manifest,
      baseSource: documented
        ? base.replace(
            'export class Base',
            '/** @fires verified - Known event. */\nexport class Base'
          )
        : base,
    });
    const file = join(app, 'view.ts');
    const configFileName = join(app, 'tsconfig.json');
    const source =
      "import {html, css} from 'lit'; import 'metadata-kit/cards'; css`x-direct::part(heading) { color: var(--manifest-accent) }`; html`<x-direct @opened=${() => {}}></x-direct>`;";
    await writeFile(file, source);
    const api = new API({cwd: app, runExternalCode: false});
    const snapshot = await api.createSnapshot({
      openProjects: [configFileName],
      openFiles: [file],
      ensurePrograms: true,
    });
    t.after(async () => {
      await snapshot.dispose();
      await api.close();
    });
    const data = await collectManifestDocumentation(
      snapshot.getConfiguredProject(configFileName),
      file,
      new Map()
    );
    assert.deepEqual(
      data.documentation[0].events.map(({name, declaredBy}) => [
        name,
        declaredBy.className,
        declaredBy.module,
      ]),
      [['opened', 'Base', join(root, 'node_modules/metadata-kit/dist/base.js')]]
    );

    const registry = await createRegistrySession({
      mode: 'consumer',
      configFileName,
      currentDirectory: app,
      eagerness: 'lazy',
    });
    t.after(() => registry.dispose());
    let remainingChecks = Infinity;
    const session = new TemplateAnalysisSessionImpl(
      registry,
      {rules: {'no-unknown-event': 'error'}},
      undefined,
      undefined,
      () => ({
        records: data.documentation,
        current: () => remainingChecks-- > 0,
      })
    );
    const {diagnostics} = await session.analyzeFile(file);
    assert.equal(
      diagnostics.some(({source}) => source === 'no-unknown-event'),
      documented
    );
    assert.ok(!diagnostics.some(({source}) => source === 'no-invalid-css'));
    const variable = source.indexOf('--manifest-accent') + 5;
    const suggestions = async () =>
      (await session.complete(file, variable)).filter(({label}) =>
        label.startsWith('--manifest-')
      );
    const proposed = await suggestions();
    assert.deepEqual(
      proposed.map(({documentation}) => documentation),
      ['Accent from CEM']
    );
    assert.equal(await session.definition(file, variable), undefined);
    remainingChecks = 1;
    assert.deepEqual(await suggestions(), []);
    assert.equal(
      session.isMarkupDocumentationCurrent(
        await session.complete(file, variable)
      ),
      true
    );
    remainingChecks = Infinity;
    const start = source.indexOf('@opened') + 1;
    const names = () => session.complete(file, start + 'opened'.length);
    const hover = () => session.hover(file, start + 1);
    assert.equal(
      (await names()).some(({label}) => label === 'opened'),
      !documented
    );
    const accepted = await hover();
    assert.equal(
      accepted?.documentation,
      documented ? undefined : 'Copied opening event.'
    );
    if (!documented) {
      assert.equal(session.isMarkupDocumentationCurrent(accepted), true);
      remainingChecks = 0;
      assert.equal(session.isMarkupDocumentationCurrent(accepted), false);
      remainingChecks = 1;
      assert.equal((await hover())?.documentation, undefined);
      remainingChecks = 1;
      assert.equal(
        (await names()).some(({label}) => label === 'opened'),
        false
      );

      manifest.modules[0].declarations.push({kind: 'class', name: 'Base'});
      await writeFile(
        join(root, 'node_modules/metadata-kit/custom-elements.json'),
        JSON.stringify(manifest)
      );
      const ambiguous = await collectManifestDocumentation(
        snapshot.getConfiguredProject(configFileName),
        file,
        new Map()
      );
      assert.deepEqual(ambiguous.documentation[0].events, []);
    }
  });
}

test('an oversized CEM leaves independently verified bindings available', async (t) => {
  const {manifest, check} = await setup(t, {
    manifest: sampleManifest('stale-alias'),
    installed: true,
  });
  await truncate(manifest, 32 * 1024 * 1024 + 1);
  for (const mode of modes) {
    await check(mode, ({record}) => {
      assert.equal(
        resolveAttribute(record, 'appearance')?.property?.name,
        'variant'
      );
      assert.equal(resolveAttribute(record, 'stale-alias'), undefined);
      assert.ok(
        record.bindingEvidence?.some(
          ({source, status, name}) =>
            source === 'implementation' &&
            status === 'confirmed' &&
            name === 'appearance'
        )
      );
    });
  }
});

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

for (const mode of modes) {
  test(
    mode + ' bundled Boolean bindings follow the installed declaring base',
    async (t) => {
      const {app, pkg, dist, check, file, cli} = await setup(t, {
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
      async function verify({record, session}, available) {
        const offered = async (marker) => {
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
          (await session.definition(file, text.indexOf('.modeless') + 2)).target
            .fileName,
          declaration
        );
        assert.equal(names(record).includes('arrow'), available);
        if (available) {
          assert.deepEqual(
            record.bindingEvidence
              .filter((b) => b.status === 'disabled')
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
          async function refresh(available) {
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
      function allowRead(path) {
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
  const {app, js, file, check} = await setup(t, {installed: true});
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
    mode + ' retains independent CEM evidence without inventing conversion',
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
      async function assertFallback(metadata = {}) {
        await check(
          mode,
          async ({record, result, session}) => {
            assert.deepEqual(names(record), ['appearance']);
            assert.equal(
              record.bindingEvidence.find((e) => e.name === 'appearance')
                .source,
              'manifest'
            );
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
              result.issues.some(
                (i) => i.code === 'attribute-conversion-unavailable'
              )
            );
            assert.match(
              (await session.hover(file, cursor)).detail,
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

test('a large CEM supplies an alias and a replacement invalidates it', async (t) => {
  const {check, manifest, file, input} = await setup(t, {
    installed: true,
    runtime: false,
    manifest: true,
  });
  const padding = ' '.repeat(8 * 1024 * 1024);
  function contents(name, extra = '') {
    return JSON.stringify(sampleManifest(name)) + padding + extra;
  }

  await writeFile(manifest, contents('appearance'));
  const text = await input('<x-direct app></x-direct>');
  for (const mode of modes) {
    await writeFile(manifest, contents('appearance'));
    await check(mode, async ({record, registry, session, analyze}) => {
      assert.deepEqual(names(record), ['appearance']);
      assert.equal(record.bindingEvidence[0].source, 'manifest');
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
  await check('lazy', async ({record}) =>
    assert.deepEqual(names(record), ['stale'])
  );
});

test('blocked metadata access can recover without a source or declaration edit', async (t) => {
  const {check, js} = await setup(t, {manifest: true});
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
  const {check, pkg, dist, js, input} = await setup(t, {manifest: true});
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

for (const mode of modes) {
  test(
    mode +
      ' selects the imported base package independently of manifest superclass and direct imports',
    async (t) => {
      const {
        app,
        pkg,
        manifest: cards,
        check,
        file,
        cli,
      } = await setup(t, {manifest: true, installed: true});
      const {manifest, js, declaration, target} = await separateBase(
        pkg,
        join(app, '../node_modules')
      );
      const runtime = await readFile(js, 'utf8');
      const original = await readFile(declaration, 'utf8');
      const source = [
        "import {html} from 'lit';",
        "import {Direct} from 'metadata-kit/cards';",
        'export const element = Direct;',
        'html`<x-direct appearance="bad"></x-direct><x-direct renamed="wide"></x-direct><x-direct ></x-direct>`;',
      ].join('\n');
      const explicit = "import '" + baseSpecifier + "';\n";
      const opaque = runtime.replaceAll('__decorate', 'foreignHelper');
      const rename = runtime.replace("'appearance'", "'renamed'");
      const disabled = runtime.replace(
        "attribute: 'appearance'",
        'attribute: false'
      );
      const states = [
        [runtime, 'appearance', 'implementation'],
        [undefined, 'appearance', 'manifest'],
        [opaque, 'appearance', 'manifest'],
        [rename, 'renamed', 'implementation'],
        [disabled, undefined, 'implementation'],
      ];
      async function inspect(
        {record, session, result},
        text,
        alias,
        origin,
        reverse
      ) {
        assert.deepEqual(names(record), alias ? [alias] : []);
        const evidence = record.bindingEvidence.find(
          (b) => b.memberName === 'variant'
        );
        assert.equal(evidence.source, origin);
        assert.equal(evidence.owner, declaration + '#Base');
        assert.equal(evidence.fileName, origin === 'manifest' ? manifest : js);
        const positions = ['appearance', 'renamed'];
        if (reverse) positions.reverse();
        for (const name of positions) {
          const offset = text.indexOf(name + '=') + 1;
          const def = await session.definition(file, offset);
          const hover = await session.hover(file, offset);
          if (alias === name) {
            assert.equal(def.target.fileName, declaration);
            const range = def.target.identifierRange;
            assert.equal(original.slice(range.start, range.end), 'variant');
            assert.ok(hover);
          } else {
            assert.equal(def, undefined);
            assert.equal(hover, undefined);
          }
        }
        return {
          evidence,
          coverage: record.analysis.incomplete,
          issues: result.issues.map((i) => i.code),
        };
      }
      const derived = JSON.parse(await readFile(cards, 'utf8'));
      for (const [body, alias, origin] of states) {
        if (body === undefined) await rm(js);
        else await writeFile(js, body);
        const direct = derived.modules[0].declarations[0];
        if (body === opaque) direct.superclass.package = 'wrong/subpath';
        if (body === rename) delete direct.superclass;
        await writeFile(cards, JSON.stringify(derived));
        let expected;
        for (const text of [source, explicit + source]) {
          await writeFile(file, text);
          for (const reverse of [false, true]) {
            const facts = await check(mode, (ctx) =>
              inspect(ctx, text, alias, origin, reverse)
            );
            expected ??= facts;
            assert.deepEqual(facts, expected);
          }
          if (text === source && [runtime, opaque].includes(body)) {
            const report = cli('view.ts');
            assert.equal(
              report.status,
              body === runtime ? 1 : 0,
              report.stderr + report.stdout
            );
            if (body === opaque)
              assert.match(report.stdout, /Incomplete coverage/);
          }
        }
      }
      derived.modules[0].declarations[0].attributes = [
        {
          name: 'foreign-claim',
          fieldName: 'variant',
          inheritedFrom: {
            name: 'Base',
            module: 'node_modules/@demo/base-kit/dist/base.js',
          },
        },
      ];
      await writeFile(cards, JSON.stringify(derived));
      const nested = join(pkg, 'node_modules/@demo/base-kit');
      await cp(target, nested, {recursive: true});
      await writeFile(js, runtime.replace("'appearance'", "'different-copy'"));
      const pkgFile = join(target, 'package.json');
      await writeFile(
        pkgFile,
        JSON.stringify({
          ...JSON.parse(await readFile(pkgFile, 'utf8')),
          version: '2.0.0',
        })
      );
      const selected = join(nested, 'dist/base.js');
      const cem = join(nested, 'custom-elements.json');
      await writeFile(selected, opaque);
      const facts = ({record}) => ({
        names: names(record),
        bindings: record.bindingEvidence,
        coverage: record.analysis.incomplete,
      });
      await check(mode, async (ctx) => {
        assert.deepEqual(names(ctx.record), ['appearance']);
        for (const [path, body, alias] of [
          [selected, rename, 'renamed'],
          [selected, disabled],
          [selected, opaque, 'appearance'],
          [cem, JSON.stringify(sampleManifest('nested')), 'nested'],
          [cem, undefined],
        ]) {
          if (body === undefined) await rm(path);
          else await writeFile(path, body);
          await ctx.registry.update([]);
          const next = facts(await ctx.analyze());
          assert.deepEqual(next.names, alias ? [alias] : []);
          assert.deepEqual(next, await check(mode, facts));
          if (alias)
            assert.ok(
              next.bindings.some(
                (b) => b.name === alias && b.fileName.startsWith(nested + '/')
              )
            );
        }
      });
    }
  );
}

test('mixed manifest keeps only applicable owner facts and respects nearer writes', async (t) => {
  const manifest = sampleManifest('stale-base');
  const baseModule = manifest.modules[0];
  baseModule.path = 'src/base.ts';
  const inheritedFrom = {name: 'Base', module: 'dist/base.js'};
  const direct = {
    kind: 'class',
    name: 'Direct',
    attributes: [
      {name: 'appearance', fieldName: 'variant', inheritedFrom},
      {
        name: 'bad-source',
        fieldName: 'variant',
        inheritedFrom: {...inheritedFrom, module: 'src/base.ts'},
      },
      {name: 'old', fieldName: 'titleText'},
      {name: 'disabled', fieldName: 'silent'},
      {name: 'local', fieldName: 'localValue'},
    ],
  };
  manifest.modules.push({
    kind: 'javascript-module',
    path: 'dist/cards.js',
    declarations: [direct],
  });
  const {check, js, dist} = await setup(t, {manifest});
  await writeFile(
    js,
    (await readFile(js, 'utf8')).replaceAll('__decorate', 'foreignHelper')
  );
  const dts = join(dist, 'cards.d.ts');
  const runtime = join(dist, 'cards.js');
  const declarations = await readFile(dts, 'utf8');
  await writeFile(
    dts,
    declarations.replace(
      'Direct extends Base {',
      'Direct extends Base { titleText:string;silent:string;localValue:string;'
    )
  );
  const source = await readFile(runtime, 'utf8');
  for (const override of ['', 'variant: options,', '...unknownProperties,']) {
    await writeFile(
      runtime,
      source.replace(
        'Direct extends Base {',
        'Direct extends Base { static properties={' +
          override +
          "titleText:{attribute:'renamed'},silent:{attribute:false}};"
      )
    );
    for (const mode of modes)
      await check(mode, async ({record}) => {
        const expected = ['renamed'];
        if (!override) expected.push('appearance');
        expected.push('local');
        assert.deepEqual(names(record).sort(), expected.sort());
        assert.ok(record.members.some((m) => m.memberName === 'variant'));
        assert.ok(record.analysis.incomplete & AnalysisCapability.attributes);
        assert.ok(
          record.bindingEvidence.some(
            (b) => b.memberName === 'silent' && b.status === 'disabled'
          )
        );
      });
  }
});

test('one inaccessible entry cannot hide a verified base reached by another import', async (t) => {
  const {check, file, dist, js} = await setup(t, {manifest: true});
  const cards = join(dist, 'cards.js');
  const source = await readFile(file, 'utf8');
  await writeFile(
    js,
    (await readFile(js, 'utf8')).replace("'appearance'", "'verified'")
  );
  for (const denied of [true, false]) {
    if (!denied) await rm(cards);
    for (const text of [source, "import 'metadata-kit';\n" + source]) {
      await writeFile(file, text);
      for (const mode of modes)
        await check(
          mode,
          async ({view}) => {
            for (const tag of ['x-direct', 'x-reexport'])
              assert.deepEqual(names(view.byTagName(tag)), ['verified']);
          },
          {allowRead: (path) => !denied || path !== cards}
        );
    }
  }
});

test('export conditions follow the actual declaration import usage', async (t) => {
  const {check, pkg, dist, app} = await setup(t, {
    manifest: true,
    installed: true,
  });
  const {target, js} = await separateBase(pkg, join(app, '../node_modules'));
  const config = join(target, 'package.json');
  const data = JSON.parse(await readFile(config, 'utf8'));
  data.exports['./components/base.js'] = {
    types: './dist/base.d.ts',
    import: './dist/base.js',
    require: './dist/require.cjs',
  };
  await writeFile(config, JSON.stringify(data));
  await writeFile(
    join(target, 'dist/require.cjs'),
    (await readFile(js, 'utf8')).replace("'appearance'", "'required'")
  );
  const file = join(app, 'view.ts');
  await writeFile(
    file,
    "import {html} from 'lit';import {Direct} from 'metadata-kit/cards';export {Direct};html`<x-direct .variant=${'wide'}></x-direct>`;"
  );
  const meta = join(pkg, 'package.json');
  const entry = JSON.parse(await readFile(meta, 'utf8'));
  const decl = await readFile(join(dist, 'cards.d.ts'), 'utf8');
  const other = "import Other = require('" + baseSpecifier + "');\n";
  for (const [suffix, expected] of [
    ['.d.cts', 'required'],
    ['.d.mts', 'appearance'],
  ]) {
    entry.exports['./cards'].types = './dist/cards' + suffix;
    await writeFile(meta, JSON.stringify(entry));
    for (const text of [other + decl, decl + other]) {
      await writeFile(join(dist, 'cards' + suffix), text);
      await check('lazy', async ({record}) =>
        assert.deepEqual(names(record), [expected])
      );
    }
  }
});

for (const mode of modes) {
  test(
    mode +
      ' direct inheritance keeps readonly attributes through an elided barrel',
    async (t) => {
      const {app, js, file, check, cli} = await setup(t, {installed: true});
      const kit = await installBundledMixin(
        join(app, '../node_modules'),
        await bundleBase(js)
      );
      await writeFile(file, thumbnailExample);
      const barrel = await readFile(kit.barrel, 'utf8');
      const observed = [];
      const attributes = ({view}) => {
        const record = view.byTagName('x-thumbnail');
        return record ? names(record).sort() : [];
      };
      const expected = [
        'appearance',
        'height',
        'loading',
        'rounding',
        'src',
        'width',
      ];

      await check(
        mode,
        async (c) => {
          assert.deepEqual(attributes(c), expected);
          const width = thumbnailExample.indexOf('width="400"');
          const labelsAt = async (position) =>
            (await c.session.complete(file, position)).map(
              (item) => item.label
            );
          const attrs = await labelsAt(
            thumbnailExample.indexOf(' ></x-thumbnail>') + 1
          );
          for (const name of expected) {
            assert.equal(
              attrs.filter((label) => label === name).length,
              1,
              name
            );
          }
          assert.ok(!attrs.includes('internal'));
          const props = await labelsAt(
            thumbnailExample.indexOf('.></x-thumbnail>') + 1
          );
          assert.ok(props.includes('src'));
          assert.ok(!props.includes('width'));
          assert.match(
            (await c.session.hover(file, width + 1)).signature,
            /width: number/
          );
          assert.equal(
            (await c.session.definition(file, width + 1)).target.fileName,
            kit.thumbnailDeclaration
          );

          const start = observed.length;
          const text = thumbnailExample.replace('width="400"', 'wi');
          await c.registry.update([{fileName: file, text}]);
          assert.deepEqual(attributes(await c.analyze()), expected);
          assert.ok((await labelsAt(width + 2)).includes('width'));
          assert.equal(
            observed.length,
            start,
            'local typing reuses the installed artifacts'
          );

          await writeFile(
            kit.barrel,
            barrel.replace('./base.js', './other.js')
          );
          await c.registry.update([]);
          assert.ok(!attributes(await c.analyze()).includes('width'));
          await writeFile(kit.barrel, barrel);
          await c.registry.update([]);
          assert.deepEqual(attributes(await c.analyze()), expected);
        },
        {observe: (event) => observed.push(event)}
      );
      if (mode === 'eager') {
        await writeFile(
          file,
          thumbnailExample.replace('loading="lazy"', 'appearance="invalid"')
        );
        const output = cli('view.ts');
        assert.equal(output.status, 1, output.stdout + output.stderr);
        assert.match(output.stdout, /no-incompatible-type-binding/);
        assert.match(
          output.stdout,
          /'width'.*attribute-conversion-unavailable/
        );
      }
    }
  );
}

test('bundled class setup preserves independent fields across static additions', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, thumbnailExample);
  const base = await readFile(kit.base, 'utf8');
  const thumbnail = await readFile(kit.thumbnail, 'utf8');
  const read = ({view}) => names(view.byTagName('x-thumbnail')).sort();
  const expected = [
    'appearance',
    'height',
    'loading',
    'rounding',
    'src',
    'width',
  ];
  const version = base.replace(
    '_Base = Base;',
    '_Base = Base; _Base.version = 2;'
  );
  const helper = join(kit.thumbnail, '../../decorate.js');
  const chunk = join(helper, '../runtime-8a2.mjs');
  await cp(helper, chunk);
  await writeFile(
    join(kit.base, '../forward.js'),
    "export {createStyleSheet as default} from './styles.js';"
  );
  const unrelated = join(helper, '../unrelated.js');
  await writeFile(unrelated, 'export default value => value;');
  const reads = new Set();
  const allowRead = (path) => {
    reads.add(path);
    return true;
  };
  for (const [label, parent, child] of [
    ['new number on the base temporary', version, thumbnail],
    [
      'static fields sharing names with instance fields',
      base + '\n_Base.appearance = "small";',
      thumbnail.replace(
        '_Thumbnail.styles',
        '_Thumbnail.width = 20, _Thumbnail.internal = "other", _Thumbnail.styles'
      ),
    ],
    [
      'static callback with private state',
      base + '\nlet count = 0; _Base.next = () => ++count;',
      thumbnail,
    ],
    [
      'literal keys and a copy of earlier static data',
      base +
        '\n_Base["version-id"] = 2; _Base.defaults = {enabled: true}; Base.options = {..._Base.defaults};',
      thumbnail.replace(
        '_Thumbnail.styles',
        '_Thumbnail["preview-label"] = "thumbnail", _Thumbnail.styles'
      ),
    ],
    [
      'a default import forwarded by the base',
      base.replace(
        "{createStyleSheet} from './styles.js'",
        "createStyleSheet from './forward.js'"
      ),
      thumbnail,
    ],
    [
      'an unrelated imported function',
      base.replace('= createStyleSheet;', '= consume;'),
      thumbnail,
    ],
    [
      'another helper and arbitrary field names',
      base
        .replace('{createStyleSheet}', '{createStyleSheet as render}')
        .replace('= createStyleSheet;', '= render;')
        .replace('_Base.createStyleSheet', '_Base.renderAsset'),
      thumbnail.replace('Base.createStyleSheet', 'Base.renderAsset'),
    ],
    [
      'an unrelated class field and extra forwarding assignment',
      base.replace(
        'extends LitElement {}',
        'extends LitElement { static extension = 5; }'
      ) + '\n_Base.someExtension = consume;',
      thumbnail,
    ],
    [
      'a computed value independent of the owner',
      base +
        '\n_Base.cache = new Map(); _Base.settings = Object.freeze({name: "custom"});',
      thumbnail,
    ],
    [
      'static data on the exported binding',
      base + '\nBase.options = {revision: 2, choices: [true, false, null]};',
      thumbnail,
    ],
    [
      'static data in a sequence',
      base,
      thumbnail.replace(
        '_Thumbnail.styles',
        '_Thumbnail.label = "preview", _Thumbnail.styles'
      ),
    ],
    [
      'a renamed helper module',
      base.replace('decorate.js', 'runtime-8a2.mjs'),
      thumbnail.replace('decorate.js', 'runtime-8a2.mjs'),
    ],
  ]) {
    await t.test(label, async () => {
      assert.ok(parent !== base || child !== thumbnail, label);
      await writeFile(kit.base, parent);
      await writeFile(
        kit.thumbnail,
        "import other from '../unrelated.js';\nother(1);\n" + child
      );
      reads.clear();
      assert.deepEqual(await check('lazy', read, {allowRead}), expected);
      assert.ok(!reads.has(unrelated));
    });
  }
});

test('an elided barrel only corroborates the named class in the installed graph', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, thumbnailExample);
  const declaration = join(kit.barrel, '../index.d.ts');
  const unused = join(kit.barrel, '../unused.js');
  await writeFile(unused, 'throw new Error("not imported");');
  const seen = new Set();
  const hasWidth = (allowRead = () => true) =>
    check(
      'lazy',
      ({view}) => {
        const record = view.byTagName('x-thumbnail');
        return !!record && names(record).includes('width');
      },
      {allowRead}
    );

  const barrel = await readFile(kit.barrel, 'utf8');
  await writeFile(kit.barrel, barrel + "\nimport './unused.js';");
  assert.ok(
    await hasWidth((path) => {
      seen.add(path);
      return true;
    })
  );
  assert.ok(seen.has(kit.barrel));
  assert.ok(!seen.has(unused));
  assert.ok(!(await hasWidth((path) => path !== kit.barrel)));
  await writeFile(kit.barrel, barrel);

  const types = await readFile(kit.thumbnailDeclaration, 'utf8');
  const also = "import Other = require('./base/index.js');\n";
  for (const source of [also + types, types + also]) {
    await writeFile(kit.thumbnailDeclaration, source);
    assert.ok(
      await hasWidth(),
      'the extends import selects its own resolution mode'
    );
  }
  await writeFile(kit.thumbnailDeclaration, types);

  for (const [path, original, replacement] of [
    [declaration, 'export {Base}', 'export type {Base}'],
    [declaration, 'export {Base}', 'export {type Base}'],
    [declaration, './base.js', './other.js'],
    [kit.barrel, 'export {Base};', 'export {Base}; export {Base};'],
    [kit.thumbnail, './base/base.js', './base/other.js'],
    [kit.base, 'export {Base}', 'export {Base as Other}'],
    [kit.base, '= createStyleSheet;', '= rewrite(Base.prototype);'],
    [kit.base, '= createStyleSheet;', '= (Base.properties = {});'],
    [
      kit.base,
      '= createStyleSheet;',
      '= (Base.prototype.constructor = Other);',
    ],
    [kit.thumbnail, 'import {Base}', 'import type {Base}'],
    [kit.thumbnailDeclaration, './base/index.js', './base/missing.js'],
  ]) {
    await t.test(replacement, async () => {
      const text = await readFile(path, 'utf8');
      assert.ok(text.includes(original), original);
      await writeFile(path, text.replace(original, replacement));
      try {
        assert.equal(await hasWidth(), false, replacement);
      } finally {
        await writeFile(path, text);
      }
    });
  }

  const direct = await readFile(kit.declaration, 'utf8');
  const conflict = "export {Other as Base} from './other.js';\n";
  for (const [order, source] of [
    ['first', conflict + direct],
    ['last', direct + conflict],
  ]) {
    await t.test('conflicting re-export ' + order, async () => {
      await writeFile(kit.declaration, source);
      assert.equal(await hasWidth(), false);
    });
  }
  await writeFile(kit.declaration, direct);
});

test('type-only use of a declared base retains independently verified runtime imports', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  const button = kit.button.replace(/\.js$/, '.d.ts');
  for (const path of [kit.thumbnailDeclaration, button]) {
    const text = await readFile(path, 'utf8');
    await writeFile(path, text.replace('import {Base}', 'import type {Base}'));
  }
  const image = await readFile(kit.thumbnail, 'utf8');
  for (const [source, tag, field] of [
    [thumbnailExample, 'x-thumbnail', 'width'],
    [buttonExample, 'x-button', 'appearance'],
  ]) {
    await writeFile(file, source);
    await check('lazy', ({view}) => {
      assert.ok(names(view.byTagName(tag)).includes(field), tag);
    });
  }
  await writeFile(kit.thumbnail, "import './base/index.js';\n" + image);
  await writeFile(file, thumbnailExample);
  await check('lazy', ({view}) => {
    assert.ok(names(view.byTagName('x-thumbnail')).includes('width'));
  });
});

for (const mode of modes) {
  test(
    mode +
      ' bundled mixin verifies the named input and anonymous base before recovering decorators',
    async (t) => {
      const {app, js, file, check, cli} = await setup(t, {installed: true});
      const modules = join(app, '../node_modules');
      const kit = await installBundledMixin(modules, await bundleBase(js));
      const text = buttonExample.replace('appearance=""', 'appearance="bad"');
      await writeFile(file, text);
      const verify = async ({view, session}) => {
        const record = view.byTagName('x-button');
        assert.ok(record, 'registration from the subclass decorator');
        assert.deepEqual(names(record).sort(), [
          'appearance',
          'disabled',
          'rounding',
        ]);
        const binding = record.bindingEvidence.find(
          (b) => b.name === 'appearance'
        );
        assert.equal(binding.status, 'confirmed');
        assert.equal(binding.owner, kit.declaration + '#Base');
        const items = async (needle, delta = 0) => {
          const i = text.indexOf(needle);
          assert.ok(i >= 0, needle);
          return (await session.complete(file, i + needle.length + delta)).map(
            (item) => item.label
          );
        };
        assert.deepEqual(
          (await items('<x-button >', -1)).filter((n) =>
            ['rounding', 'appearance', 'disabled', 'context', 'plain'].includes(
              n
            )
          ),
          ['disabled', 'appearance', 'rounding']
        );
        assert.deepEqual(
          (await items('<x-button ?')).filter((n) =>
            ['rounding', 'appearance', 'disabled', 'context', 'plain'].includes(
              n
            )
          ),
          ['disabled']
        );
        assert.deepEqual(
          (await items('appearance="')).sort(),
          appearances.toSorted()
        );
        assert.deepEqual((await items('rounding="')).sort(), ['big', 'small']);
        for (const binding of ['.appearance=', 'appearance=']) {
          const loc = text.indexOf(binding) + 2;
          const hover = await session.hover(file, loc);
          assert.match(hover.signature, /Appearance \| undefined/);
          assert.equal(hover.detail.match(/"[^"]+"/g).length, 14);
          const link = await session.definition(file, loc);
          assert.equal(link.target.fileName, kit.declaration);
        }
      };
      await check(mode, async (c) => {
        await verify(c);
        const old = await readFile(kit.barrel, 'utf8');
        await writeFile(kit.barrel, old.replace('./base.js', './other.js'));
        await c.registry.update([]);
        const broken = (await c.analyze()).view.byTagName('x-button');
        assert.ok(!broken || !names(broken).includes('appearance'));
        await writeFile(kit.barrel, old);
        await c.registry.update([]);
        await verify({...c, ...(await c.analyze())});
      });
      const output = cli('view.ts');
      assert.equal(output.status, 1, output.stdout + output.stderr);
      assert.match(output.stdout, /no-incompatible-type-binding/);
    }
  );
}

for (const mode of modes) {
  test(
    mode + ' bundled mixin follows a changed declaration merge in the consumer',
    async (t) => {
      const {app, js, file, check} = await setup(t, {installed: true});
      await installBundledMixin(
        join(app, '../node_modules'),
        await bundleBase(js)
      );
      const input = (type) =>
        buttonExample +
        "\ndeclare module '@demo/buttons/base' { interface Base {proof?:" +
        type +
        '} }';
      const attributes = ({view}) => {
        const record = view.byTagName('x-button');
        return record ? names(record).sort() : [];
      };
      await writeFile(file, input('string'));
      const operations = [];
      await check(
        mode,
        async (c) => {
          const initial = attributes(c);
          const count = operations.length;
          await c.registry.update([
            {
              fileName: file,
              text: input('string').replace(
                'rounding="big"',
                'rounding="small"'
              ),
            },
          ]);
          assert.deepEqual(attributes(await c.analyze()), initial);
          assert.equal(operations.length, count, 'unchanged declaration merge');
          assert.deepEqual(initial, ['appearance', 'disabled', 'rounding']);
          for (const type of ['number', 'string']) {
            const text = input(type);
            await writeFile(file, text);
            const fresh = await check(mode, attributes);
            assert.deepEqual(
              fresh,
              type === 'string' ? initial : [],
              type + ' fresh'
            );
            await c.registry.update([{fileName: file, text}]);
            assert.deepEqual(
              attributes(await c.analyze()),
              fresh,
              type + ' incremental'
            );
            assert.deepEqual(attributes(c), initial, 'previous view');
          }
        },
        {observe: (event) => operations.push(event)}
      );
    }
  );
}

test('bundled mixin verifies named and star exports and the entire constructor shape', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, buttonExample);
  const barrel = join(kit.mixin, '../index.d.ts');
  const owner = kit.button.replace(/\.js$/, '.d.ts');
  const signature = await readFile(kit.mixin, 'utf8');
  const star = await readFile(barrel, 'utf8');
  const button = await readFile(owner, 'utf8');
  await writeFile(join(kit.mixin, '../other.d.ts'), signature);
  const cases = [
    [barrel, "export {WithForm,FormFeature} from './feature.js';", true],
    [
      barrel,
      "export type * from './other.js';\nexport {WithForm,FormFeature} from './feature.js';",
      true,
    ],
    [
      barrel,
      "export type {WithForm} from './feature.js';\nexport {FormFeature} from './feature.js';",
      false,
    ],
    [barrel, star + "export * from './other.js';", false],
    [
      barrel,
      "export {FormFeature} from './feature.js';\nexport {WithForm} from './other.js';",
      false,
    ],
    [kit.mixin, signature.replace('=> T;', '=> Date;'), false],
    [owner, button.replace('=> T;', '=> Date;'), false],
    [kit.mixin, signature.replace('=> T;', '=> {unrelated:T};'), false],
    [
      kit.mixin,
      signature.replace(
        'abstract new (...args:any[])=>{context?:string;proof?:string}',
        'string'
      ),
      false,
    ],
    [kit.mixin, signature.replace(' & T;', ' & Date;'), false],
    [
      kit.mixin,
      signature
        .replace('WithForm:', 'WithForm:((x:Date)=>Date)&(')
        .replace(' & T;', ' & T);'),
      false,
    ],
  ];
  for (const [path, text, available] of cases) {
    await t.test(text.replace(/\s+/g, ' ').slice(-95), async () => {
      await writeFile(path, text);
      try {
        await check('lazy', (c) =>
          assert.equal(!!c.view.byTagName('x-button'), available, text)
        );
      } finally {
        await writeFile(
          path,
          path === kit.mixin ? signature : path === owner ? button : star
        );
      }
    });
  }
});
test('bundled mixin rejects unverified owner and prototype escapes', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, buttonExample);
  const button = await readFile(kit.button, 'utf8');
  const base = await readFile(kit.base, 'utf8');
  const barrel = await readFile(kit.barrel, 'utf8');
  await writeFile(
    join(kit.base, '../impostor.js'),
    base.replace('{type: String}', '{attribute:"wrong",type:String}')
  );
  const checkBase = async () =>
    check('lazy', (c) => {
      const record = c.view.byTagName('x-button');
      return record ? names(record) : [];
    });
  const control = await checkBase();
  assert.ok(control.includes('appearance'));
  await writeFile(
    kit.base,
    base.replace(
      'export {Base};',
      'customElements.define("x-base", Base); export {Base};'
    )
  );
  assert.ok(
    (await checkBase()).includes('appearance'),
    'verified registry call'
  );
  await writeFile(kit.base, base);
  const styles = '[Base.styles]';
  const baseStyles = '_Base.styles = [LitElement.styles];';
  const method = base.replace(
    'extends LitElement {}',
    'extends LitElement { static reset() { this.properties = {appearance:{attribute:false}}; } }'
  );
  assert.notEqual(method, base);
  await writeFile(kit.base, method);
  try {
    assert.ok((await checkBase()).includes('appearance'), 'unused method');
    for (const call of ['Base.reset()', 'Base.reset`value`']) {
      const changed = button.replace(styles, '[' + call + ']');
      assert.notEqual(changed, button);
      await writeFile(kit.button, changed);
      assert.ok(!(await checkBase()).includes('appearance'), call);
    }
  } finally {
    await writeFile(kit.base, base);
    await writeFile(kit.button, button);
  }

  for (const [path, needle, replacement] of [
    [kit.button, "import './base/index.js';", ''],
    [
      kit.button,
      "import {Base} from './base/base.js';",
      "import {Base} from './base/impostor.js';",
    ],
    [
      kit.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { Button.properties = {appearance:{attribute:false}}; } }',
    ],
    [
      kit.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { if(yes) this.properties = {appearance:{attribute:false}}; } }',
    ],
    [
      kit.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { const x=this.properties={appearance:{attribute:false}}; } }',
    ],
    [kit.button, styles, '[rewrite(null, Base.prototype)]'],
    [kit.button, styles, '[(Base.properties={},Base.styles)]'],
    [kit.button, styles, '[(_Button.prototype.constructor=Other)]'],
    [kit.button, styles, '[Base.createStyleSheet(Base.prototype)]'],
    [kit.button, styles, '[Base.createStyleSheet(Base)]'],
    [
      kit.button,
      styles,
      '[Base.createProperty("appearance", {attribute:false})]',
    ],
    [kit.button, styles, '[Base.finalize`value`]'],
    [
      kit.button,
      styles,
      '[([Base.createStyleSheet] = [reset]), Base.createStyleSheet()]',
    ],
    [
      kit.button,
      styles,
      '[({compile: Base.createStyleSheet} = other), Base.createStyleSheet()]',
    ],
    [
      kit.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static createProperty() {} }',
    ],
    [
      kit.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { this.createProperty = () => {}; } }',
    ],
    [
      kit.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { this.prototype.constructor = Other; } }',
    ],
    [
      kit.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { this["elementProperties"].clear(); } }',
    ],
    [
      kit.button,
      styles,
      '[(() => { Base.createStyleSheet = other; })(), Base.createStyleSheet(styles)]',
    ],
    [kit.button, '_Button.formAssociated', '_Button["properties"]'],
    [
      kit.base,
      'apply([property',
      '_Base.createProperty = () => {}; apply([property',
    ],
    [kit.base, 'apply([property', '_Base.finalize = () => {}; apply([property'],
    [
      kit.base,
      'apply([property',
      'class Other extends LitElement {} _Base.cache = Object.assign((Base ?? {}).prototype, {constructor: Other}); apply([property',
    ],
    [kit.button, styles, '[Object.assign(Base.properties, {})]'],
    [kit.button, styles, '[(delete Base.properties.appearance)]'],
    [kit.button, '_Button.formAssociated', '_Button[key]'],
    [kit.button, '_Button.formAssociated', '_Button.__proto__'],
    [kit.button, '_Button.formAssociated', '_Button.observedAttributes'],
    [kit.button, '_Button.formAssociated', '_Button.elementProperties'],
    [kit.button, '_Button.formAssociated', '_Button.properties'],
    [kit.base, '[LitElement.styles]', '[rewrite(null,Base.prototype)]'],
    [kit.base, '[LitElement.styles]', '[(() => { Base.properties = {}; })()]'],
    [kit.base, baseStyles, '_Base.properties = {};'],
    [kit.base, baseStyles, '_Base.prototype.constructor = Other;'],
    [
      kit.base,
      'export {Base};',
      'rewrite(null,Base.prototype); export {Base};',
    ],
    [
      kit.base,
      'apply([property',
      'function rewrite(_,C){C.prototype.constructor=class Other extends LitElement{};} rewrite([],Base); apply([property',
    ],
    [
      kit.base,
      'apply([property',
      'const fake={define(_,C){C.prototype.constructor=class Other{};}}; fake.define("x-fake",Base); apply([property',
    ],
    [
      kit.base,
      'apply([property',
      'rewrite([decorator()],Base); apply([property',
    ],
    [
      kit.base,
      'apply([property',
      'const customElements={define(_,C){C.prototype.constructor=class Other{};}}; customElements.define("x-fake",Base); apply([property',
    ],
    [
      kit.base,
      'apply([property',
      'fake.registry.define("x-fake",Base); apply([property',
    ],
    [
      kit.base,
      'apply([property',
      'function borrow(){ return apply([],Base); } apply([property',
    ],
    [
      kit.button,
      'Button = apply([customElement',
      'const props = Button.properties = {appearance:{attribute:false}}; Button = apply([customElement',
    ],
    [
      kit.button,
      'Button = apply([customElement',
      'if(yes) Button.properties = {appearance:{attribute:false}}; Button = apply([customElement',
    ],
    [
      kit.base,
      'apply([property',
      'function rewrite(_, p){p.constructor=class Other{};} rewrite([],Base.prototype); apply([property',
    ],
    [
      kit.base,
      'export {Base};',
      'Base.prototype.constructor = Other; export {Base};',
    ],
  ]) {
    await t.test(replacement || 'missing side-effect import', async () => {
      const original = path === kit.base ? base : button;
      const changed = original.replace(needle, replacement);
      assert.notEqual(changed, original);
      await writeFile(path, changed);
      try {
        const attrs = await checkBase();
        assert.ok(
          !attrs.includes('appearance') && !attrs.includes('wrong'),
          JSON.stringify(attrs)
        );
      } finally {
        await writeFile(path, original);
      }
    });
  }
  await writeFile(
    join(kit.base, '../redirect.js'),
    "export {Base} from './impostor.js';"
  );
  await writeFile(
    kit.button,
    button
      .replace("import './base/index.js';", '')
      .replace('./base/base.js', './base/redirect.js')
  );
  assert.ok(
    !(await checkBase()).includes('wrong'),
    'a different re-export cannot substitute for a missing barrel'
  );
  await writeFile(kit.barrel, barrel.replace('./base.js', './impostor.js'));
  await writeFile(
    kit.button,
    button.replace('./base/base.js', './base/index.js')
  );
  assert.ok(
    !(await checkBase()).includes('wrong'),
    'matching barrel spellings must also converge'
  );
});

test('bundled mixin star traversal shares the distinct declaration budget', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, buttonExample);
  const barrel = join(kit.mixin, '../index.d.ts');
  const star = await readFile(barrel, 'utf8');
  const names = Array.from({length: 513}, (_, index) => 'types' + index);
  for (const name of names)
    await writeFile(
      join(kit.mixin, '../' + name + '.d.ts'),
      'export type ' + name + '=string;'
    );
  const exports = names.map((name) => "export * from './" + name + ".js';");
  const checkButton = () =>
    check('lazy', (c) => !!c.view.byTagName('x-button'));
  await writeFile(barrel, star + exports.join('\n'));
  assert.equal(await checkButton(), false);
  await writeFile(barrel, star + exports.slice(0, 4).join('\n'));
  assert.equal(await checkButton(), true);
});

for (const mode of modes) {
  test(
    mode + ' bundled mixin follows a merge outside the indexed import graph',
    async (t) => {
      const {app, js, file, check} = await setup(t, {installed: true});
      await installBundledMixin(
        join(app, '../node_modules'),
        await bundleBase(js)
      );
      const input = (type) =>
        '/// <reference path="./merge.d.ts" />\n' +
        buttonExample +
        '\nexport type Proof = ' +
        type +
        ';';
      await writeFile(
        join(app, 'merge.d.ts'),
        "import type {Proof} from './view.js'; import '@demo/buttons/base'; declare module '@demo/buttons/base' { interface Base {proof?: Proof} }"
      );
      await writeFile(file, input('string'));
      const matches = (c) => !!c.view.byTagName('x-button');
      await check(mode, async (c) => {
        assert.equal(matches(c), true);
        for (const type of ['number', 'string']) {
          const text = input(type);
          await writeFile(file, text);
          const fresh = await check(mode, matches);
          assert.equal(fresh, type === 'string', 'fresh ' + type);
          await c.registry.update([{fileName: file, text}]);
          assert.equal(matches(await c.analyze()), fresh, 'updated ' + type);
        }
      });
    }
  );
}

test('bundled mixin respects static overrides at the actual declaring owner', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, buttonExample);
  const button = await readFile(kit.button, 'utf8');
  const base = await readFile(kit.base, 'utf8');
  const disabled = '{appearance:{attribute:false}}';
  for (const [source, original, match, write, expected] of [
    [
      kit.button,
      button,
      'WithForm(Base) {}',
      'WithForm(Base) {static properties = ' + disabled + ';}',
      ['disabled', 'rounding'],
    ],
    [
      kit.button,
      button,
      'WithForm(Base) {}',
      'WithForm(Base) {static ["properties"] = ' + disabled + ';}',
      ['disabled', 'rounding'],
    ],
    [
      kit.button,
      button,
      'WithForm(Base) {}',
      'WithForm(Base) {static get "properties"() {return ' + disabled + ';}}',
      ['disabled', 'rounding'],
    ],
    [
      kit.button,
      button,
      'WithForm(Base) {}',
      'WithForm(Base) {static {this.properties=' + disabled + ';}}',
      ['disabled', 'rounding'],
    ],
    [
      kit.button,
      button,
      'export {Button};',
      'Button.properties = ' + disabled + '; export {Button};',
      ['disabled', 'rounding'],
    ],
    [
      kit.button,
      button,
      'export {Button};',
      'Button["properties"] = ' + disabled + '; export {Button};',
      ['disabled', 'rounding'],
    ],
    [
      kit.base,
      base,
      'export {Base};',
      "Base.properties = {plain:{attribute:'plain-name',type:Boolean}}; export {Base};",
      ['appearance', 'disabled', 'plain-name', 'rounding'],
    ],
  ]) {
    await t.test(write, async () => {
      await writeFile(source, original.replace(match, write));
      try {
        await check('lazy', (c) =>
          assert.deepEqual(names(c.view.byTagName('x-button')).sort(), expected)
        );
      } finally {
        await writeFile(source, original);
      }
    });
  }
});

test('bundled mixin distinguishes static reads from writes and uses a single installed owner across strategies', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(
    file,
    buttonExample +
      '\nexport const baseExample=html`<x-base appearance="outline"></x-base>`;'
  );
  const button = await readFile(kit.button, 'utf8');
  const base = await readFile(kit.base, 'utf8');
  for (const statement of [
    'static { void this.properties; }',
    'static { if (Button.properties) void Button.properties.appearance; }',
    'static cache = this.properties;',
    'static cache = Button.properties = {appearance:{attribute:false}};',
    'static cache = (this.properties.appearance = {attribute:false});',
    'static { delete this.properties.appearance; }',
    'static { Object.assign(this.properties, {appearance:{attribute:false}}); }',
  ]) {
    await t.test(statement, async () => {
      await writeFile(
        kit.button,
        button.replace(
          'WithForm(Base) {}',
          'WithForm(Base) {' + statement + '}'
        )
      );
      await check('lazy', ({view}) => {
        const model = view.byTagName('x-button');
        const safe =
          !statement.includes('attribute:false') &&
          !statement.includes('delete');
        assert.equal(!!model && names(model).includes('appearance'), safe);
      });
    });
  }
  await writeFile(kit.button, button);
  await t.test(
    'a confirmed local variable registers its anonymous class',
    async () => {
      await writeFile(
        kit.base,
        base.replace(
          'export {Base};',
          'customElements.define("x-base", Base); export {Base};'
        )
      );
      await check('lazy', ({view}) => {
        const record = view.byTagName('x-base');
        assert.ok(record);
        assert.equal(record.registrations[0].fileName, kit.base);
        assert.ok(names(record).includes('appearance'));
      });
    }
  );
  await t.test(
    'verified observedAttributes and decorators share the same anonymous base',
    async () => {
      await writeFile(
        kit.base,
        base.replace(
          'extends LitElement {}',
          "extends LitElement {static get observedAttributes(){return ['plain']} get plain(){return true}}"
        )
      );
      for (const mode of modes)
        await check(mode, ({view}) => {
          assert.deepEqual(names(view.byTagName('x-button')).sort(), [
            'appearance',
            'disabled',
            'plain',
            'rounding',
          ]);
        });
    }
  );
});

for (const mode of modes) {
  test(
    mode +
      ' static helper inherited across packages leaves all bindings available',
    async (t) => {
      const {app, js, file, check, cli} = await setup(t, {installed: true});
      const kit = await installInheritedStatics(
        join(app, '../node_modules'),
        await bundleBase(js)
      );
      await writeFile(file, actionExample);
      const original = await readFile(kit.base, 'utf8');

      function api({view}) {
        const fields = (tag) => {
          const record = view.byTagName(tag);
          assert.ok(record, tag);
          return names(record).sort();
        };
        return {mixed: fields('x-action'), direct: fields('x-simple-action')};
      }
      const expected = {
        mixed: actionAttributes,
        direct: ['label', 'shape', 'size', 'variant', 'width'],
      };
      await check(mode, async (c) => {
        const labels = async (needle) => {
          const start = actionExample.indexOf(needle);
          assert.ok(start >= 0);
          const items = await c.session.complete(
            file,
            start + needle.length - 1
          );
          return items.map(({label}) => label);
        };
        const verify = async (current) => {
          assert.deepEqual(api(current), expected);
          for (const needle of ['<x-action >', '<x-action sha>']) {
            const all = await labels(needle);
            for (const attribute of actionAttributes) {
              assert.equal(
                all.filter((label) => label === attribute).length,
                1,
                attribute
              );
            }
            assert.ok(!all.includes('defaults') && !all.includes('buildtheme'));
          }
          const flags = await labels('<x-action ?>');
          for (const flag of ['busy', 'disabled', 'quiet'])
            assert.ok(flags.includes(flag));
          assert.deepEqual(
            (await labels('variant=""')).sort(),
            actionVariants.toSorted()
          );
          assert.equal((await labels('shape=""')).length, 8);
          assert.equal((await labels('size=""')).length, 5);
          for (const binding of ['variant="outline"', '.variant=']) {
            const offset = actionExample.indexOf(binding) + 2;
            const hover = await c.session.hover(file, offset);
            assert.match(hover.signature, /Variant/);
            assert.equal(hover.detail.match(/"[^"]+"/g).length, 14);
            assert.equal(
              (await c.session.definition(file, offset)).target.fileName,
              kit.declaration
            );
          }
        };
        await verify(c);
        await writeFile(kit.base, original + '\n_ActionBase.revision = 42;');
        await c.registry.update([]);
        await verify(await c.analyze());
        assert.deepEqual(await check(mode, api), expected);
        assert.deepEqual(api(c), expected);
      });
      if (mode === 'eager') {
        await writeFile(
          file,
          actionExample.replace('variant="outline"', 'variant="invalid"')
        );
        const output = cli('view.ts');
        assert.equal(output.status, 1, output.stdout + output.stderr);
        assert.match(
          output.stdout,
          /Incompatible attribute value for 'variant'/
        );
      }
    }
  );
}

test('inherited static helpers do not hide configuration changes on a decorated owner', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installInheritedStatics(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, actionExample);
  const original = await readFile(kit.action, 'utf8');
  const disabled = '{variant:{attribute:false}}';
  for (const [label, body] of [
    ['class field', 'static properties = ' + disabled + ';'],
    [
      'spread from parent',
      'static properties = {...super.properties,variant:{attribute:false}};',
    ],
    [
      'literal parent key',
      'static ["properties"] = {...super["properties"], variant:{attribute:false}};',
    ],
    ['literal key', 'static ["properties"] = ' + disabled + ';'],
    ['getter', 'static get "properties"() { return ' + disabled + '; }'],
    ['assignment in a block', 'static { this.properties = ' + disabled + '; }'],
  ]) {
    await t.test(label, async () => {
      const next = original.replace(
        'enhance(ActionBase) {}',
        'enhance(ActionBase) { ' + body + ' }'
      );
      assert.notEqual(next, original);
      await writeFile(kit.action, next);
      await check('lazy', ({view}) => {
        assert.deepEqual(
          names(view.byTagName('x-action')).sort(),
          actionAttributes.filter((key) => key !== 'variant')
        );
        assert.ok(names(view.byTagName('x-simple-action')).includes('variant'));
      });
    });
  }
});

for (const mode of modes) {
  test(
    mode +
      ' static maps on direct and mixed children of a decorated base have separate owners',
    async (t) => {
      const {app, js, file, check} = await setup(t, {installed: true});
      await installInheritedStatics(
        join(app, '../node_modules'),
        await bundleBase(js)
      );
      await writeFile(file, mapsExample);
      await check(mode, async ({view, session}) => {
        for (const [tag, expected] of [
          ['x-mapped-simple', ['label', 'shape', 'size', 'width']],
          ['x-mapped-action', ['caption', 'shape', 'size', 'width']],
          ['x-unrelated-action', []],
        ]) {
          const owner = view.byTagName(tag);
          assert.ok(owner, tag);
          assert.deepEqual(names(owner).sort(), expected, tag);
          const position =
            mapsExample.indexOf('<' + tag + ' >') + tag.length + 2;
          const offered = (await session.complete(file, position)).map(
            (item) => item.label
          );
          const relevant = [
            'caption',
            'label',
            'variant',
            'shape',
            'size',
            'width',
          ];
          assert.deepEqual(
            offered.filter((item) => relevant.includes(item)).sort(),
            expected,
            tag
          );
        }
      });
    }
  );
}

test('only an invoked method that changes the parent affects a bundled child', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, buttonExample);
  const base = await readFile(kit.base, 'utf8');
  const button = await readFile(kit.button, 'utf8');
  const mutation = 'properties = {appearance:{attribute:false}};';
  const hasAppearance = () =>
    check('lazy', ({view}) => {
      const current = view.byTagName('x-button');
      return !!current && names(current).includes('appearance');
    });
  const method = (receiver) =>
    base.replace(
      'extends LitElement {}',
      'extends LitElement { static reset() { ' +
        receiver +
        '.' +
        mutation +
        ' } }'
    );
  const assigned = (body) =>
    base + '\n_Base.reset = function () { ' + body + ' };';
  for (const [label, source, safe] of [
    ['anonymous class using its outer name', method('Base'), false],
    [
      'static arrow in a class field',
      base.replace(
        'extends LitElement {}',
        'extends LitElement { static reset = () => {this.' + mutation + '}; }'
      ),
      false,
    ],
    [
      'function assigned after declaration',
      assigned('this.' + mutation),
      false,
    ],
    ['assigned function using outer name', assigned('Base.' + mutation), false],
    [
      'arrow using the class alias',
      base + '\n_Base.reset = () => { _Base.' + mutation + ' };',
      false,
    ],
    ['ordinary assigned function', assigned('return this.styles;'), true],
    ['ordinary static callback', base + '\n_Base.reset = () => "local";', true],
  ]) {
    await t.test(label, async () => {
      assert.notEqual(source, base);
      await writeFile(kit.base, source);
      await writeFile(kit.button, button);
      assert.equal(await hasAppearance(), true, 'unused');
      for (const path of ['./base/base.js', './base/index.js']) {
        const next = button
          .replace("from './base/base.js'", "from '" + path + "'")
          .replace('[Base.styles]', '[Base.reset()]');
        assert.notEqual(next, button);
        assert.ok(next.includes("from '" + path + "'"));
        await writeFile(kit.button, next);
        assert.equal(await hasAppearance(), safe, path);
      }
    });
  }
});

test('static maps require an accepted reactive ancestor after a dependency edit', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installInheritedStatics(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, mapsExample);
  const source = await readFile(kit.base, 'utf8');
  const disabled = source.replace(
    'extends Foundation {}',
    'extends Foundation { static createProperty() {} }'
  );
  assert.notEqual(source, disabled);
  const inspect = ({view}) =>
    ['x-mapped-simple', 'x-mapped-action', 'x-unrelated-action'].map((tag) => {
      const owner = view.byTagName(tag);
      assert.ok(owner, tag);
      return names(owner).sort();
    });
  const expected = [
    ['label', 'shape', 'size', 'width'],
    ['caption', 'shape', 'size', 'width'],
    [],
  ];
  await check('lazy', async (c) => {
    assert.deepEqual(inspect(c), expected);
    try {
      await writeFile(kit.base, disabled);
      await c.registry.update([]);
      const now = await c.analyze();
      assert.deepEqual(inspect(now), [[], [], []]);
      assert.deepEqual(await check('eager', inspect), [[], [], []]);
      assert.deepEqual(inspect(c), expected);
    } finally {
      await writeFile(kit.base, source);
    }
    await c.registry.update([]);
    assert.deepEqual(inspect(await c.analyze()), expected);
  });
});

test('nested image edits distinguish a readonly attribute from property writes', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, thumbnailExample);
  const binding = 'width="400"';
  const start = thumbnailExample.indexOf(binding);
  assert.ok(start > 0);
  const observed = [];
  await check(
    'lazy',
    async ({registry, session, analyze}) => {
      const before = observed.length;
      for (const prefix of [
        '',
        'w',
        'wi',
        'wid',
        'widt',
        'width',
        'widt',
        'wid',
        'wi',
        'w',
        '',
        '.',
        '.w',
        '.width',
      ]) {
        const text = thumbnailExample.replace(binding, prefix);
        await registry.update([{fileName: file, text}]);
        await analyze();
        const position = start + prefix.length;
        const items = await session.complete(file, position);
        const widths = items.filter((item) => item.label === 'width');
        if (prefix.startsWith('.')) {
          assert.equal(widths.length, 0, prefix);
        } else {
          assert.equal(widths.length, 1, prefix);
          const [width] = widths;
          assert.equal(width.kind, 'attribute');
          assert.equal(width.insertText, 'width');
          assert.deepEqual(width.range, {start, end: position});
          assert.ok(!items.some((item) => item.label === 'loading'));
          assert.ok(items.some((item) => item.label === 'height'));
        }
        assert.equal(
          observed.length,
          before,
          'consumer input must reuse the installed packages'
        );
      }
      for (const text of [
        thumbnailExample.replace(binding, '.width=${400}'),
        thumbnailExample,
      ]) {
        await registry.update([{fileName: file, text}]);
        await analyze();
        assert.match(
          (await session.hover(file, start + 2)).signature,
          /width: number/
        );
        assert.equal(
          (await session.definition(file, start + 2)).target.fileName,
          kit.thumbnailDeclaration
        );
      }
    },
    {observe: (event) => observed.push(event)}
  );
});

test('a missing declaration for a render result leaves readonly attributes usable', async (t) => {
  const {app, js, file, check} = await setup(t, {installed: true});
  // A published return type can name a transitive package that the consumer
  // cannot resolve. Keep that failure outside the complete image fixture.
  const pkg = join(app, '../node_modules/@demo/preview');
  await mkdir(pkg, {recursive: true});
  const declaration = join(pkg, 'index.d.ts');
  await writeFile(
    join(pkg, 'package.json'),
    JSON.stringify({
      name: '@demo/preview',
      type: 'module',
      exports: {'.': {types: './index.d.ts', default: './index.js'}},
    })
  );
  await cp(await bundleBase(js), join(pkg, 'runtime.mjs'));
  await writeFile(
    declaration,
    [
      "import {LitElement} from 'lit';",
      'export declare class Preview extends LitElement {',
      '  readonly width?: number;',
      '  render(): import("@demo/renderer").TemplateResult<1>;',
      '}',
      'declare global { interface HTMLElementTagNameMap {"x-preview": Preview;} }',
    ].join('\n')
  );
  await writeFile(
    join(pkg, 'index.js'),
    [
      "import apply from './runtime.mjs';",
      "import {LitElement, html} from 'lit';",
      "import {property} from 'lit/decorators.js';",
      'export class Preview extends LitElement { render() { return html`<img width=${this.width}>`; } }',
      "apply([property({type: Number})], Preview.prototype, 'width', void 0);",
      "customElements.define('x-preview', Preview);",
    ].join('\n')
  );
  const text = [
    "import {html} from 'lit';",
    "export {Preview} from '@demo/preview';",
    'html`<x-preview width="400"></x-preview><x-preview wi></x-preview>`;',
  ].join('\n');
  await writeFile(file, text);
  const position = text.indexOf(' wi>') + 3;
  const field = text.indexOf('width="400"') + 1;
  for (const mode of modes)
    await t.test(mode, async () => {
      await check(mode, async ({view, session}) => {
        const record = view.byTagName('x-preview');
        assert.ok(record);
        assert.ok(
          record.analysis.issues.some(
            (issue) =>
              issue.code === 'semantic-error-type' &&
              issue.message.includes('render')
          ),
          JSON.stringify(record.analysis.issues)
        );
        assert.deepEqual(names(record), ['width']);
        const items = await session.complete(file, position);
        const widths = items.filter((item) => item.label === 'width');
        assert.equal(widths.length, 1);
        assert.deepEqual(widths[0].range, {start: position - 2, end: position});
        assert.match(
          (await session.hover(file, field)).signature,
          /width: number/
        );
        assert.equal(
          (await session.definition(file, field)).target.fileName,
          declaration
        );
      });
    });
});
