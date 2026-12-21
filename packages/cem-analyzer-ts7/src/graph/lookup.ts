import {
  dependencyFiles,
  getImplementationFileName,
  type ModuleGraph,
  type ModuleRecord,
  type ModuleDependency,
} from './module-graph.js';
import {countWork} from '../work.js';

const indexes = new WeakMap<ModuleGraph, ModuleLookup>();

/** One reverse index per immutable graph. The public array retains discovery order. */
export function lookup(graph: ModuleGraph) {
  let index = indexes.get(graph);
  if (!index) {
    index = new ModuleLookup(graph);
    indexes.set(graph, index);
  }
  return index;
}

interface Route {
  rank: number;
  edges: ModuleDependency[];
}

const routes = new WeakMap<ModuleRecord['dependencies'], Map<string, Route>>();

// An importer can reach one file through two different specifiers or
// through both the declaration and implementation of an imported symbol.
export function outgoing({dependencies}: ModuleRecord) {
  let result = routes.get(dependencies);
  if (result) return result;
  result = new Map();
  countWork('graphModules');
  countWork('graphEdges', dependencies.length);
  for (const edge of dependencies)
    for (const target of dependencyFiles(edge)) {
      let route = result.get(target);
      if (!route) {
        route = {rank: result.size, edges: []};
        result.set(target, route);
      }
      route.edges.push(edge);
    }
  routes.set(dependencies, result);
  return result;
}

export interface Traversal {
  order: Map<string, number>;
  parents: Map<string, string>;
  children: Map<string, readonly string[]>;
}

interface IndexUpdate extends Traversal {
  modules: Map<string, ModuleRecord>;
  incoming: Map<string, Map<string, readonly ModuleDependency[]>>;
  declarations: Map<string, string>;
  bindings: Map<string, Set<string>>;
}

export function storeLookup(graph: ModuleGraph, update: IndexUpdate) {
  indexes.set(graph, new ModuleLookup(graph, update));
}

class ModuleLookup implements IndexUpdate {
  readonly modules: Map<string, ModuleRecord>;
  readonly order: Map<string, number>;
  readonly parents: Map<string, string>;
  readonly children: Map<string, readonly string[]>;
  readonly incoming: Map<string, Map<string, readonly ModuleDependency[]>>;
  readonly declarations: Map<string, string>;
  readonly bindings: Map<string, Set<string>>;

  constructor(graph: ModuleGraph, update?: IndexUpdate) {
    this.modules = update?.modules ?? new Map();
    this.order = update?.order ?? new Map();
    this.parents = update?.parents ?? new Map();
    this.children = update?.children ?? new Map();
    this.incoming = update?.incoming ?? new Map();
    this.declarations = update?.declarations ?? new Map();
    this.bindings = update?.bindings ?? new Map();
    if (update) return;

    const roots = new Set(graph.rootFiles);
    for (const [rank, record] of graph.modules.entries()) {
      const file = record.fileName;
      this.modules.set(file, record);
      this.order.set(file, rank);
      const implementation = getImplementationFileName(file);
      if (implementation) this.declarations.set(implementation, file);
      const children: string[] = [];
      for (const [target, route] of outgoing(record)) {
        const links = this.incoming.get(target) ?? new Map();
        links.set(file, route.edges);
        this.incoming.set(target, links);
        // Keep reverse binding edges separate. A side-effect import can
        // change reachability without carrying a type back to its owner.
        if (route.edges.some((edge) => !edge.sideEffectOnly)) {
          const consumers = this.bindings.get(target) ?? new Set();
          consumers.add(file);
          this.bindings.set(target, consumers);
        }
        if (roots.has(target) || this.parents.has(target)) continue;
        this.parents.set(target, file);
        children.push(target);
      }
      if (children.length) this.children.set(file, children);
    }
  }

  importersOf(file: string, mode: 'bindings' | 'all' = 'bindings') {
    const targets = new Set(
      mode === 'all' ? this.incoming.get(file)?.keys() : this.bindings.get(file)
    );
    const declaration = this.declarations.get(file);
    if (declaration) targets.add(declaration);
    const implementation = getImplementationFileName(file);
    if (implementation && this.modules.has(implementation))
      targets.add(implementation);
    return targets;
  }

  affected(files: Iterable<string>, mode: 'bindings' | 'all' = 'bindings') {
    const affected = new Set(files);
    for (const file of affected) {
      countWork('graphModules');
      const targets = this.importersOf(file, mode);
      countWork('graphEdges', targets.size);
      for (const target of targets) affected.add(target);
    }
    return affected;
  }
}

/**
 * A failed resolution can erase a target and its entire dependency chain.
 * Recover only paths behind imports that are still present but unresolved.
 * Removed and redirected imports no longer require their previous targets.
 */
export function requiredModule(graph: ModuleGraph, previous?: ModuleGraph) {
  const modules = lookup(graph).modules;
  if (!previous || graph === previous || !graph.unresolvedModules.length)
    return (file: string) => modules.has(file);

  const old = lookup(previous).modules;
  const pending = new Set<string>();
  for (const {fileName, moduleSpecifier} of graph.unresolvedModules) {
    for (const edge of old.get(fileName)?.dependencies ?? []) {
      if (edge.moduleSpecifier === moduleSpecifier) {
        for (const target of dependencyFiles(edge)) pending.add(target);
      }
    }
  }

  for (const file of pending) {
    if (modules.has(file)) continue;
    for (const edge of old.get(file)?.dependencies ?? []) {
      for (const target of dependencyFiles(edge)) pending.add(target);
    }
  }
  return (file: string) => modules.has(file) || pending.has(file);
}
