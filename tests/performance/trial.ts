import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
  parseLitTemplate,
  type RegistrySession,
  type RegistryView,
  type DiscoveryTimingInfo,
  type LazyRegistrySession,
} from '../../packages/analyzer-core/dist/index.js';
import {largeProject, componentCount} from './large.js';
import {cycles, warmup} from './memory.js';

const [, , scenario, mode, trialIndex] = process.argv;
const collectTiming = mode === 'counters';
const repeats = collectTiming ? 1 : Number(mode);
const samples: Record<string, number[]> = {};
const counters: Record<string, Record<string, number>> = {};
const memory = process.env.LIT_PERF_RESOURCES
  ? await import('./resources.js')
  : undefined;

async function finish(registry: RegistrySession) {
  try {
    await memory?.settled('afterWork');
  } finally {
    await registry.dispose();
    if (memory) {
      await memory.disposed();
      memory.checkpoint('disposed');
    }
  }
}

function record(name: string, ms: number) {
  if (!collectTiming) (samples[name] ??= []).push(ms);
}

async function measure<T>(
  registry: RegistrySession,
  name: string,
  operation: () => Promise<T>
) {
  let before: DiscoveryTimingInfo['totals'] | undefined;
  if (collectTiming) {
    await registry.resetTimingInfo();
    before = (await registry.getTimingInfo()).totals;
  }

  const start = performance.now();
  const result = await operation();
  record(name, performance.now() - start);

  if (before) {
    const after = await registry.getTimingInfo();
    assert.ok(after.enabled);
    counters[name] = Object.fromEntries(
      (
        [
          'requestCount',
          'bytesSent',
          'bytesReceived',
          'sourceFilesFetched',
        ] as const
      ).map((key) => [key, after.totals[key] - before[key]])
    );
  }

  return result;
}

async function repeat<T>(
  registry: RegistrySession,
  name: string,
  operation: () => Promise<T>,
  check: (result: T) => void
) {
  check(await operation());
  for (let i = 0; i < repeats; i++) {
    check(await measure(registry, name, operation));
  }
}

async function templateProject() {
  const currentDirectory = resolve(
    'tests/fixtures/reference/apps/playground/inputs'
  );
  const fileName = resolve(
    currentDirectory,
    'src/incompatible-type-binding.ts'
  );
  const component = resolve(currentDirectory, 'src/counter-element.ts');
  const text = await readFile(fileName, 'utf8');
  return {
    fileName,
    text,
    component,
    options: {
      mode: 'standalone' as const,
      currentDirectory,
      rootFiles: [fileName, component],
    },
  };
}

async function templates() {
  const project =
    scenario === 'large' ? largeProject() : await templateProject();
  const {fileName, text, options} = project;
  const component = 'component' in project ? project.component : undefined;
  const start = performance.now();
  const registry = await createRegistrySession({...options, collectTiming});

  try {
    const session = createTemplateAnalysisSession(registry);
    record('create', performance.now() - start);
    const analyze = () => session.analyzeFile(fileName);
    const initial = await measure(registry, 'firstAnalysis', analyze);
    record('coldTotal', performance.now() - start);
    memory?.checkpoint('firstAnalysis');
    const {diagnostics} = initial;
    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0].source, 'no-incompatible-type-binding');
    const position = text.lastIndexOf('.count') + 1;
    assert.deepEqual(diagnostics[0].range, {
      start: position,
      end: position + 5,
    });

    if (scenario === 'large') {
      const view = await registry.collect();
      for (let index = 0; index < componentCount; index++)
        assert.ok(view.byTagName('perf-card-' + index));
      assert.ok(view.byTagName('md-dialog'));
      assert.ok(view.byTagName('md-slider'));
    }

    if (scenario === 'memory-sustained') {
      assert.ok(memory);
      assert.equal(initial.documents.length, 2);
      const deleted = text.slice(0, text.indexOf('export const invalid'));
      const verifyRecovery = async () => {
        const restored = await analyze();
        assert.deepEqual(restored.diagnostics, diagnostics);
        assert.equal(restored.documents.length, 2);
        const idle = await analyze();
        assert.equal(idle.snapshotId, restored.snapshotId);
        assert.deepEqual(idle.diagnostics, diagnostics);
        return restored.snapshotId;
      };
      let previous = initial.snapshotId;
      for (let i = 1; i <= warmup + cycles; i++) {
        await registry.update([
          {fileName, text: text.replace("'bad'", String(i))},
        ]);
        const edit = await analyze();
        assert.notEqual(edit.snapshotId, previous);
        assert.equal(edit.documents.length, 2);
        assert.deepEqual(edit.diagnostics, []);
        await registry.update([{fileName, text: deleted}]);
        const removal = await analyze();
        assert.notEqual(removal.snapshotId, edit.snapshotId);
        assert.equal(removal.documents.length, 1);
        assert.deepEqual(removal.diagnostics, []);
        await registry.removeOverlays([fileName]);
        previous = await verifyRecovery();
        assert.notEqual(previous, removal.snapshotId);
        if (i === warmup || i === warmup + cycles / 2)
          await memory.settled('cycle' + (i - warmup));
      }
      return;
    }

    if (scenario === 'edit') {
      const changed = text.replace("'bad'", '42');
      const edit = async () => {
        await registry.update([{fileName, text: changed}]);
        return analyze();
      };
      const restore = async () => {
        await registry.removeOverlays([fileName]);
        return analyze();
      };

      for (let i = 0; i < repeats; i++) {
        const fixed = await measure(registry, 'editAndAnalyze', edit);
        assert.equal(fixed.diagnostics.length, 0);
        const restored = await measure(registry, 'restoreAndAnalyze', restore);
        assert.deepEqual(restored.diagnostics, diagnostics);
        assert.notEqual(fixed.snapshotId, restored.snapshotId);
        if (i === 0) memory?.checkpoint('firstEditCycle');
      }
      return;
    }

    for (let i = 0; i < repeats; i++) {
      const warm = await measure(registry, 'warmAnalysis', analyze);
      assert.deepEqual(warm.diagnostics, diagnostics);
      assert.equal(warm.documents[0], initial.documents[0]);
    }

    await repeat(
      registry,
      'hover',
      () => session.hoverProperty(fileName, position + 1),
      (item) => assert.equal(item?.typeText, 'number')
    );
    const target =
      component ??
      resolve(
        options.currentDirectory,
        'src/card-' + (componentCount - 1) + '.ts'
      );
    await repeat(
      registry,
      'definition',
      () => session.definitionProperty(fileName, position + 1),
      (item) => assert.equal(item?.target.fileName, target)
    );

    if (scenario === 'template') {
      const incomplete =
        text + '\nhtml`<counter-element . ></counter-element>`;';
      await registry.update([{fileName, text: incomplete}]);
      await repeat(
        registry,
        'completion',
        () =>
          session.completeProperties(
            fileName,
            incomplete.lastIndexOf(' . ') + 2
          ),
        (items) =>
          assert.ok(
            items.some(
              (item) => item.name === 'count' && item.typeText === 'number'
            )
          )
      );
    }
  } finally {
    await finish(registry);
  }
}

async function largeEdit() {
  const {fileName, options} = largeProject();
  const active = options.files.slice(componentCount - 20, componentCount);
  const card = active.at(-1)!;
  const original = 'perf-card-' + (componentCount - 1);
  const changed = 'perf-card-alt';
  const edits = [{...card, text: card.text.replace(original, changed)}, card];

  // Balance process warm-up across the two independent sessions.
  const scopes = {
    rootOnly: [fileName],
    withImports: [fileName, ...active.map((file) => file.fileName)],
  };
  if (!collectTiming) {
    for (const name of Object.keys(scopes)) samples[name] = [];
  }
  const entries = Object.entries(scopes);
  if (Number(trialIndex) % 2) entries.reverse();

  for (const [name, files] of entries) {
    const registry = await createRegistrySession({
      ...options,
      retentionBound: 1,
      collectTiming,
    });
    try {
      let view = await registry.collectScope(files);
      assert.ok(view.byTagName(original));
      for (let i = 0; i < repeats; i++) {
        const previous = view;
        const edit = edits[i % 2];
        view = await measure(registry, name, () => registry.update([edit]));
        assert.notEqual(view.snapshotId, previous.snapshotId);
        assert.ok(view.generation > previous.generation);
        assert.deepEqual(view.overlayFiles, [card.fileName]);
        assert.ok(view.byTagName(i % 2 ? original : changed));
        assert.ok(!view.byTagName(i % 2 ? changed : original));
        assert.ok(view.byTagName('md-dialog'));
        for (const file of active)
          assert.ok(registry.isProjectSourceFile(file.fileName));
      }
    } finally {
      await registry.dispose();
    }
  }
}

async function largeMember() {
  const {fileName, options} = largeProject();
  const card = options.files[componentCount - 1];
  const tag = 'perf-card-' + (componentCount - 1);
  const edits = [
    {...card, text: card.text.replace('count = 0;', "count = 'updated';")},
    card,
  ];
  const registry = await createRegistrySession({
    ...options,
    retentionBound: 1,
    collectTiming,
  });
  try {
    let view = await registry.collectScope([fileName]);
    const id = view.byTagName(tag)!.declarationEvidence.id;
    view = await registry.enrich([id]);
    assert.equal((await registry.memberType(id, 'count'))?.text, 'number');
    memory?.checkpoint('primed');
    if (!collectTiming) samples.updateAndQuery = [];
    for (let i = 0; i < repeats; i++) {
      const previous = view;
      const result = await measure(registry, 'updateAndQuery', async () => {
        await registry.update([edits[i % 2]]);
        view = await registry.enrich([id]);
        return registry.memberType(id, 'count');
      });
      assert.notEqual(view.snapshotId, previous.snapshotId);
      assert.ok(view.generation > previous.generation);
      assert.equal(view.byTagName(tag)?.declarationEvidence.id, id);
      assert.ok(view.byTagName('md-dialog'));
      assert.equal(result?.text, i % 2 ? 'number' : 'string');
      assert.equal(result?.reference.snapshotId, view.snapshotId);
    }
  } finally {
    await finish(registry);
  }
}

async function checker() {
  const fileName = '/virtual/wide.ts';
  const fields = Array.from({length: 1000}, (_, index) => 'field' + index);
  const text = [
    'export class Wide extends HTMLElement {',
    ...fields.map((name) => name + ' = 0;'),
    '}',
    "customElements.define('wide-element', Wide);",
  ].join('\n');
  const start = performance.now();
  const registry = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [{fileName, text}],
    collectTiming,
  });

  try {
    record('create', performance.now() - start);
    const view = await measure(registry, 'firstCollect', () =>
      registry.collect()
    );
    record('coldTotal', performance.now() - start);
    const component = view.byTagName('wide-element');
    assert.ok(component?.declaration.members);
    assert.deepEqual(
      component.declaration.members.map((member) => member.name),
      fields
    );
    assert.ok(
      component.declaration.members.every(
        (member) => member.kind === 'field' && member.type?.text === 'number'
      )
    );
    assert.equal(
      new Set(component.members.map((member) => member.type?.id)).size,
      fields.length
    );
    assert.deepEqual(component.analysis.issues, []);
    await repeat(
      registry,
      'cachedCollect',
      () => registry.collect(),
      (cached) => assert.equal(cached, view)
    );
    if (collectTiming) assert.equal(counters.cachedCollect.requestCount, 0);
  } finally {
    await registry.dispose();
  }
}

async function discovery(scenario: 'lazy' | 'eager') {
  // Use the same four package distributions as the functional suite. Keep
  // setup and cleanup outside the observed interval on both revisions.
  const {createDiscoveryProject} =
    await import('../helpers/discovery-project.js');
  let cleanup: (() => void) | undefined;
  try {
    const currentDirectory = createDiscoveryProject((dispose) => {
      cleanup = dispose;
    }, resolve('tests/fixtures/reference'));
    await measureDiscovery(scenario, currentDirectory);
  } finally {
    cleanup?.();
  }
}

async function measureDiscovery(
  scenario: 'lazy' | 'eager',
  currentDirectory: string
) {
  const configFileName = resolve(currentDirectory, 'tsconfig.json');
  const consumer = resolve(currentDirectory, 'src/consumer.ts');
  const lazy = scenario === 'lazy';
  const start = performance.now();
  const registry = await createRegistrySession({
    mode: 'consumer',
    eagerness: scenario,
    currentDirectory,
    configFileName,
    collectTiming,
  });

  try {
    record('create', performance.now() - start);
    const scope = () =>
      (registry as LazyRegistrySession).collectScope([consumer]);
    const collect = () => registry.collect();
    const view = await measure(
      registry,
      lazy ? 'firstScope' : 'firstCollect',
      lazy ? scope : collect
    );
    record('coldTotal', performance.now() - start);
    const id = view.byTagName('fixture-current-lit')!.declarationEvidence.id;
    assert.ok(view.byTagName('md-dialog'));
    const check = (current: RegistryView) =>
      assert.equal(
        current.byTagName('fixture-current-lit')?.declarationEvidence.id,
        id
      );
    await repeat(registry, 'cachedCollect', collect, check);
    if (collectTiming) assert.equal(counters.cachedCollect.requestCount, 0);

    if (lazy) {
      await repeat(registry, 'repeatScope', scope, check);
      check(
        await measure(registry, 'enrichOne', () =>
          (registry as LazyRegistrySession).enrich([id])
        )
      );
    }

    const query = () => registry.memberType(id, 'count');
    assert.equal(
      (await measure(registry, 'firstMemberType', query))?.text,
      'number'
    );
    await repeat(registry, 'repeatMemberType', query, (item) =>
      assert.equal(item?.text, 'number')
    );
  } finally {
    await registry.dispose();
  }
}

async function parser() {
  const inputs = [
    ...[20, 40, 80].map((size) => [
      'comment' + size,
      '<!-- ' + '${1}'.repeat(size) + ' -->',
    ]),
    ...[8000, 16000, 32000].map((size) => [
      'raw' + size,
      '<textarea></' + 'X'.repeat(size) + '></textarea>',
    ]),
  ];
  const fileName = resolve('parser.ts');
  const text = [
    'declare const html: any;',
    ...inputs.map(
      ([, prefix]) =>
        'html`' + prefix + '<counter-element .count=${1}></counter-element>`;'
    ),
  ].join('\n');
  const registry = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: process.cwd(),
    rootFiles: [fileName],
    files: [{fileName, text}],
  });

  try {
    const records = await registry.extractTaggedTemplates(fileName);
    assert.equal(records.length, inputs.length);
    for (const [index, [name]] of inputs.entries()) {
      const parse = () => parseLitTemplate(records[index]);
      parse();
      for (let i = 0; i < repeats; i++) {
        const start = performance.now();
        const document = parse();
        record(name, performance.now() - start);
        const property = document.bindings.find(
          (binding) => binding.kind === 'property'
        );
        assert.equal(property?.elementTagName, 'counter-element');
        assert.equal(
          text.slice(property.nameRange!.start, property.nameRange!.end),
          'count'
        );
      }
    }
  } finally {
    await registry.dispose();
  }
}

if (scenario === 'parser') await parser();
else if (scenario === 'large-member') await largeMember();
else if (scenario === 'checker') await checker();
else if (scenario === 'large-edit') await largeEdit();
else if (scenario === 'lazy' || scenario === 'eager') await discovery(scenario);
else await templates();

console.log(JSON.stringify(collectTiming ? counters : samples));
