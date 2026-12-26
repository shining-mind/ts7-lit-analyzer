import assert from 'node:assert/strict';
import {setup, modes} from './metadata-project.js';
import {test} from 'vitest';
import {API} from 'typescript/async';
import {truncate, writeFile, rename} from 'node:fs/promises';
import {createTestProject} from './project-builder.js';
import {join} from 'node:path';
import {base, fixture, sampleManifest} from './helpers/declaration-metadata.js';
import {
  createRegistrySession,
  resolveAttribute,
} from '../packages/analyzer-core/dist/index.js';
import {collectManifestDocumentation} from '../packages/cem-analyzer-ts7/dist/embedded.js';
import {TemplateLanguages} from '../packages/analyzer-core/dist/template/language.js';
import {StartupDocumentation} from '../packages/analyzer-core/dist/server/startup-documentation.js';
import {TemplateAnalysisSessionImpl} from '../packages/analyzer-core/dist/template/analysis.js';

test('startup manifests follow the selected consumer routes and reject obsolete bytes', async (t) => {
  const {root} = createTestProject(t.onTestFinished);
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
      assert.ok(data);
      assert.ok(data.current());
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
      assert.ok(matched);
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
        assert.ok(early && early.kind === 'completion');
        assert.ok(early.items.some(({label}) => label === 'appearance'));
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
      assert.ok(revoked);
      assert.deepEqual(revoked.documentation, []);
      const refreshed = await collectManifestDocumentation(
        project,
        file,
        new Map(),
        {},
        data
      );
      assert.ok(refreshed);
      assert.equal(refreshed.documentation[0].attributes[0].name, 'new-appear');

      const dirty = await collectManifestDocumentation(
        project,
        file,
        new Map([[input, JSON.stringify(manifest)]])
      );
      assert.ok(dirty);
      assert.deepEqual(dirty.documentation, []);
      const denied = await collectManifestDocumentation(
        project,
        file,
        new Map(),
        {allowRead: (path) => path !== input}
      );
      assert.ok(denied);
      assert.deepEqual(denied.documentation, []);
    } finally {
      await snapshot.dispose();
    }
  } finally {
    await api.close();
  }
});

for (const documented of [false, true]) {
  test(`retains CEM event prose independently of the unknown-event rule (${documented ? 'documented' : 'open'} coverage)`, async (t) => {
    const {root} = createTestProject(t.onTestFinished);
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
    t.onTestFinished(async () => {
      await snapshot.dispose();
      await api.close();
    });
    const data = await collectManifestDocumentation(
      snapshot.getConfiguredProject(configFileName)!,
      file,
      new Map()
    );
    assert.ok(data);
    assert.deepEqual(
      data.documentation[0].events.map(({name, declaredBy}) => [
        name,
        declaredBy!.className,
        declaredBy!.module,
      ]),
      [['opened', 'Base', join(root, 'node_modules/metadata-kit/dist/base.js')]]
    );

    const registry = await createRegistrySession({
      mode: 'consumer',
      configFileName,
      currentDirectory: app,
      eagerness: 'lazy',
    });
    t.onTestFinished(() => registry.dispose());
    let remainingChecks = Infinity;
    const documentation = () => ({
      records: data.documentation,
      current: () => remainingChecks-- > 0,
    });
    const enabled = new TemplateAnalysisSessionImpl(
      registry,
      {rules: {'no-unknown-event': 'error'}},
      undefined,
      undefined,
      documentation
    );
    const disabled = new TemplateAnalysisSessionImpl(
      registry,
      {rules: {'no-unknown-event': 'off'}},
      undefined,
      undefined,
      documentation
    );
    const {diagnostics} = await enabled.analyzeFile(file);
    assert.equal(
      diagnostics.some(({source}) => source === 'no-unknown-event'),
      documented
    );
    assert.ok(
      !(await disabled.analyzeFile(file)).diagnostics.some(
        ({source}) => source === 'no-unknown-event'
      )
    );
    assert.ok(!diagnostics.some(({source}) => source === 'no-invalid-css'));
    const variable = source.indexOf('--manifest-accent') + 5;
    const suggestions = async () =>
      (await enabled.complete(file, variable)).filter(({label}) =>
        label.startsWith('--manifest-')
      );
    const proposed = await suggestions();
    assert.deepEqual(
      proposed.map(({documentation}) => documentation),
      ['Accent from CEM']
    );
    assert.equal(await enabled.definition(file, variable), undefined);
    remainingChecks = 1;
    assert.deepEqual(await suggestions(), []);
    assert.equal(
      enabled.isMarkupDocumentationCurrent(
        await enabled.complete(file, variable)
      ),
      true
    );
    remainingChecks = Infinity;
    const start = source.indexOf('@opened') + 1;
    for (const session of [enabled, disabled]) {
      remainingChecks = Infinity;
      const names = () => session.complete(file, start + 'opened'.length);
      const hover = () => session.hover(file, start + 1);
      assert.equal(
        (await names()).some(({label}) => label === 'opened'),
        true
      );
      const accepted = await hover();
      assert.equal(accepted?.documentation, 'Copied opening event.');
      assert.equal(session.isMarkupDocumentationCurrent(accepted!), true);
      remainingChecks = 0;
      assert.equal(session.isMarkupDocumentationCurrent(accepted!), false);
      remainingChecks = 1;
      assert.equal((await hover())?.documentation, undefined);
      remainingChecks = 1;
      assert.equal(
        (await names()).some(({label}) => label === 'opened'),
        false
      );
    }

    if (!documented) {
      manifest.modules[0].declarations.push({kind: 'class', name: 'Base'});
      await writeFile(
        join(root, 'node_modules/metadata-kit/custom-elements.json'),
        JSON.stringify(manifest)
      );
      const ambiguous = await collectManifestDocumentation(
        snapshot.getConfiguredProject(configFileName)!,
        file,
        new Map()
      );
      assert.ok(ambiguous);
      assert.deepEqual(ambiguous.documentation[0].events, []);
    }
  });
}

test('an oversized CEM leaves independently verified bindings available', async (t) => {
  const {manifest, check} = await setup(t.onTestFinished, {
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
