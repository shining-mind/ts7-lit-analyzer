import {lookup, outgoing, type Traversal} from './lookup.js';
import type {ModuleGraph, ModuleRecord} from './module-graph.js';
import {countWork} from '../work.js';

interface Reachability extends Traversal {
  added: Set<string>;
  removed: Set<string>;
  moved: Set<string>;
}

// On the previous breadth-first tree, only a subtree that loses its first
// path can expose a suppressed incoming edge. An earlier path can in turn
// reveal a shortcut from any node that it moves forward.
export function reachability(
  previous: ModuleGraph,
  updates: ReadonlyMap<string, ModuleRecord>,
  read: (file: string) => ModuleRecord
): Reachability {
  const prior = lookup(previous);
  const added = new Set<string>();
  const removed = new Set<string>();
  const moved = new Set<string>();
  const roots = new Set(previous.rootFiles);
  const delayed = new Set<string>();
  const replay = new Set<string>();
  for (const [file, source] of updates) {
    const old = prior.modules.get(file);
    if (!old || old.dependencies === source.dependencies) continue;
    const before = [...outgoing(old).keys()].filter(
      (child) => !roots.has(child)
    );
    const after = [...outgoing(source).keys()].filter(
      (child) => !roots.has(child)
    );
    if (
      before.length === after.length &&
      before.every((name, i) => name === after[i])
    )
      continue;
    replay.add(file);
    const retained = after.filter((name) => prior.parents.get(name) === file);
    let offset = 0;
    for (const target of before) {
      if (prior.parents.get(target) !== file) continue;
      if (!outgoing(source).has(target)) {
        delayed.add(target);
      } else if (retained[offset++] !== target) {
        delayed.add(target);
        moved.add(target);
      }
    }
  }
  if (!replay.size)
    return {
      order: prior.order,
      parents: prior.parents,
      children: prior.children,
      added,
      removed,
      moved,
    };

  // A second parent of a delayed file can be the new winner. Insert its
  // candidate at its original ordinal, without walking a barrel's edges.
  const alternatives = new Map<string, string[]>();
  for (const target of delayed) {
    for (const child of prior.children.get(target) ?? []) delayed.add(child);
    countWork('candidateParents', prior.incoming.get(target)?.size ?? 0);
    for (const origin of prior.incoming.get(target)?.keys() ?? []) {
      if (prior.parents.get(target) === origin || replay.has(origin)) continue;
      const candidates = alternatives.get(origin) ?? [];
      candidates.push(target);
      alternatives.set(origin, candidates);
    }
  }

  const children = new Map(prior.children);
  const parents = new Map(prior.parents);
  const order = new Map(previous.rootFiles.map((name, i) => [name, i]));
  function candidates(file: string) {
    if (replay.has(file) || moved.has(file) || added.has(file)) {
      const routes = outgoing(read(file));
      countWork('graphEdges', routes.size);
      return routes.keys();
    }
    const current = prior.children.get(file) ?? [];
    const extra = alternatives.get(file)?.filter((name) => !order.has(name));
    if (!extra?.length) return current;
    const routes = outgoing(read(file));
    countWork('graphEdges', extra.length);
    return [...current, ...extra].sort(
      (a, b) => routes.get(a)!.rank - routes.get(b)!.rank
    );
  }

  // Materialize the public order using cached child lists. Stable sources
  // require neither a module read nor reconsideration of their imports.
  let same = true;
  for (const [file, rank] of order) {
    if (same && prior.order.get(file) !== rank) same = false;
    const priorList = prior.children.get(file);
    const list: string[] = [];
    for (const target of candidates(file)) {
      if (order.has(target)) continue;
      order.set(target, order.size);
      list.push(target);
      if (!prior.modules.has(target)) added.add(target);
      else if (moved.has(file) || prior.parents.get(target) !== file)
        moved.add(target);
      parents.set(target, file);
    }
    if (!list.length) children.delete(file);
    else if (
      priorList?.length !== list.length ||
      priorList.some((child, i) => child !== list[i])
    )
      children.set(file, list);
  }
  for (const file of delayed)
    if (!order.has(file)) {
      removed.add(file);
      parents.delete(file);
      children.delete(file);
      moved.delete(file);
    }
  countWork('orderEntries', order.size);
  const unchanged = same && prior.order.size === order.size;
  if (unchanged) moved.clear();
  return {
    order: unchanged ? prior.order : order,
    parents,
    children,
    added,
    removed,
    moved,
  };
}
