import assert from 'node:assert/strict';
import {test} from 'node:test';
import {lookup} from '../dist/graph/lookup.js';
import {
  addProvenance,
  dependencyFiles,
  type ModuleDependency,
  type ModuleGraph,
  type ModuleRecord,
} from '../dist/graph/module-graph.js';
import {projectGraph} from '../dist/graph/observed.js';
import {withAnalyzerWork, type AnalyzerWork} from '../dist/embedded.js';

function record(fileName: string, ...names: string[]): ModuleRecord {
  return {
    fileName,
    provenance: [],
    dependencies: names.map((name) => ({
      moduleSpecifier: name,
      resolutionMode: undefined,
      ...(name === '?' ? {} : {resolvedFileName: name, consumerFileName: name}),
    })),
  };
}

// A complete traversal on each revision is deliberately independent of
// the incremental reachability and reverse indexes.
function build(
  rootFiles: string[],
  inputs: Map<string, ModuleRecord>
): ModuleGraph {
  const ordered = new Map<string, ModuleRecord>();
  const hints = new Map<string, ModuleDependency>();
  const unresolvedModules: ModuleGraph['unresolvedModules'] = [];
  const files = new Set(rootFiles);
  for (const fileName of files) {
    const {dependencies} = inputs.get(fileName)!;
    const hint = hints.get(fileName);
    ordered.set(fileName, {
      fileName,
      dependencies,
      provenance: [],
      ...(hint?.packageName && {packageName: hint.packageName}),
      ...(hint?.packageVersion && {packageVersion: hint.packageVersion}),
    });
    for (const edge of dependencies) {
      if (!edge.resolvedFileName && !edge.ambient)
        unresolvedModules.push({
          fileName,
          moduleSpecifier: edge.moduleSpecifier,
        });
      for (const target of dependencyFiles(edge)) {
        if (!hints.has(target)) hints.set(target, edge);
        files.add(target);
      }
    }
  }
  addProvenance(rootFiles, ordered);
  return {rootFiles, modules: [...ordered.values()], unresolvedModules};
}

function verify(actual: ModuleGraph, expected: ModuleGraph) {
  assert.deepEqual(actual, expected);
  const a = lookup(actual);
  const b = lookup(expected);
  assert.deepEqual(a.order, b.order);
  assert.deepEqual(a.parents, b.parents);
  assert.deepEqual(a.children, b.children);
  assert.deepEqual(a.bindings, b.bindings);
  assert.deepEqual(a.incoming, b.incoming);
  assert.deepEqual(a.declarations, b.declarations);
  assert.deepEqual(a.modules, b.modules);
  for (const file of b.modules.keys()) {
    assert.deepEqual(a.importersOf(file), b.importersOf(file), file);
  }
}

test('observed graph retains unrelated modules and bounds visits during a sequence of imports', () => {
  for (const size of [4, 256]) {
    const inputs = new Map<string, ModuleRecord>();
    for (let i = 0; i < size; i++) {
      const file = 'leaf-' + i;
      inputs.set(file, record(file, 'shared'));
    }
    inputs.set('feed', record('feed', ...inputs.keys()));
    inputs.set('shared', record('shared'));
    inputs.set('app', record('app', 'feed'));
    let prior = build(['app'], inputs);
    const retained = lookup(prior).modules.get('leaf-2');
    for (const [app, add] of [
      [record('app', 'leaf-0', 'feed'), undefined],
      [record('app', 'leaf-0', 'feed', 'new'), record('new', '?')],
      [record('app', 'leaf-0', 'feed', 'new', '?'), undefined],
      [record('app', 'feed'), undefined],
    ] as const) {
      const updates = new Map([[app.fileName, app]]);
      if (add) updates.set(add.fileName, add);
      for (const [file, module] of updates) inputs.set(file, module);
      const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
      const current = withAnalyzerWork(work, () =>
        projectGraph(prior, prior, updates, undefined)
      );
      verify(current, build(['app'], inputs));
      assert.ok(work.counts.graphModules! <= 16, JSON.stringify(work.counts));
      assert.ok(work.counts.graphEdges! <= 48, JSON.stringify(work.counts));
      assert.equal(lookup(current).modules.get('leaf-2'), retained);
      prior = current;
    }
  }
});

test('observed graph matches a fresh traversal after shortcuts, cycles, duplicates, redirects and recovery', () => {
  const keys = [
    'app',
    'other',
    'a',
    'b',
    'c',
    'd',
    'e',
    'f',
    'g',
    'h',
    'i',
    'j',
    'k',
    'l',
    'm',
    'view.d.ts',
    'view.js',
  ];
  const inputs = new Map(keys.map((key) => [key, record(key)]));
  const roots = keys.slice(0, 2);
  let seed = 3814;
  function choose(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  }
  function change(file: string) {
    const dependencies: ModuleDependency[] = [];
    const count = choose(6);
    for (let i = 0; i < count; i++) {
      const target = keys[choose(keys.length)];
      const kind = choose(11);
      const edge = record(file, kind < 2 ? '?' : target).dependencies[0];
      if (kind === 1) edge.ambient = true;
      if (kind === 2) edge.sideEffectOnly = true;
      if (kind === 3) {
        edge.packageName = 'package-' + file;
        edge.packageVersion = '1.0.0';
        edge.consumerFileName = 'link/' + target;
      }
      if (target === 'view.d.ts' && edge.resolvedFileName && kind % 2)
        edge.implementationFileName = 'view.js';
      dependencies.push(edge);
    }
    return {fileName: file, provenance: [], dependencies};
  }
  for (const file of keys) inputs.set(file, change(file));
  let project = build(keys, inputs);
  let active = build(roots, inputs);
  for (let turn = 0; turn < 240; turn++) {
    const prior = structuredClone(active);
    const changes = new Map<string, ModuleRecord>();
    const length = 1 + choose(3);
    for (let i = 0; i < length; i++) {
      const file = keys[choose(keys.length)];
      changes.set(file, change(file));
    }
    for (const [file, module] of changes) inputs.set(file, module);
    const current = projectGraph(active, project, changes, undefined);
    const index = projectGraph(project, project, changes, undefined);
    verify(current, build(roots, inputs));
    verify(index, build(keys, inputs));
    assert.deepEqual(active, prior);
    active = current;
    project = index;
  }
});

test('observed graph finds a surviving path through a consumer outside the project graph', () => {
  const inputs = new Map([
    ['app', record('app', 'x')],
    ['other', record('other', 'x')],
    ['x', record('x')],
  ]);
  const project = build(['app'], inputs);
  const active = build(['app', 'other'], inputs);
  const app = record('app');
  inputs.set('app', app);
  const changes = new Map([['app', app]]);
  verify(
    projectGraph(project, project, changes, undefined),
    build(['app'], inputs)
  );
  verify(
    projectGraph(active, project, changes, undefined),
    build(['app', 'other'], inputs)
  );
});

test('observed graph leaves the first path untouched when only a later importer reorders', () => {
  for (const size of [4, 256]) {
    const inputs = new Map<string, ModuleRecord>();
    for (let i = 0; i < size; i++) inputs.set('item-' + i, record('item-' + i));
    inputs.set('feed', record('feed', ...inputs.keys()));
    inputs.set('small', record('small'));
    inputs.set('first', record('first', 'feed', 'small'));
    inputs.set('second', record('second', 'feed', 'small'));
    const graph = build(['first', 'second'], inputs);
    lookup(graph);
    const second = record('second', 'small', 'feed');
    inputs.set('second', second);
    const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
    const current = withAnalyzerWork(work, () =>
      projectGraph(graph, graph, new Map([['second', second]]), undefined)
    );
    verify(current, build(['first', 'second'], inputs));
    assert.ok(work.counts.candidateParents! <= 4, JSON.stringify(work.counts));
    assert.ok(work.counts.graphEdges! <= 8, JSON.stringify(work.counts));
  }
});
