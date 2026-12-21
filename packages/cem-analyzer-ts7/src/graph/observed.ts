import {isDeepStrictEqual} from 'node:util';
import {countWork, decision} from '../work.js';
import {lookup, outgoing, storeLookup} from './lookup.js';
import {reachability} from './reachability.js';
import {
  addUniqueProvenance,
  getImplementationFileName,
  type ModuleGraph,
  type ModuleRecord,
} from './module-graph.js';

interface Changes {
  sources: Set<string>;
  rerouted: Set<string>;
  moved: Set<string>;
  added: Set<string>;
  removed: Set<string>;
}

const changes = new WeakMap<ModuleGraph, Changes>();

/** Only for the direct successor produced by projectGraph. Keep names,
 * never the previous program or a chain of earlier graphs. */
export function graphUpdate(previous: ModuleGraph, current: ModuleGraph) {
  return previous === current ? undefined : changes.get(current);
}

/** Derive both program and consumer graphs from one resolution of
 * the affected importers. Existing dependency evidence is immutable. */
export function projectGraph(
  previous: ModuleGraph,
  project: ModuleGraph,
  updates: Map<string, ModuleRecord>,
  fallbackCount: number | undefined
): ModuleGraph {
  const prior = lookup(previous);
  const known = lookup(project).modules;
  const read = (file: string) => {
    const source =
      updates.get(file) ?? prior.modules.get(file) ?? known.get(file);
    if (!source)
      throw new Error('Missing source in the observed import graph.');
    return source;
  };
  const replaced = new Set<string>();
  for (const [file, record] of updates) {
    const old = prior.modules.get(file);
    if (
      old &&
      (old.dependencies !== record.dependencies ||
        !isDeepStrictEqual(old.referencePaths, record.referencePaths))
    )
      replaced.add(file);
  }
  if (!replaced.size) return previous;

  const traversal = reachability(previous, updates, read);
  const {order, added, removed, moved} = traversal;
  decision(
    prior.order === order ? 'unchanged-topology' : 'reachability-changed'
  );

  const incoming = new Map(prior.incoming);
  const bindings = new Map(prior.bindings);
  const touched = new Set<string>();
  const edited = new Set<string>();
  const sources = new Set([...replaced, ...added, ...removed]);
  for (const name of new Set([...sources, ...moved])) {
    const old = prior.modules.get(name);
    const before = old && outgoing(old);
    const after = order.has(name) ? outgoing(read(name)) : undefined;
    for (const target of new Set([
      ...(before?.keys() ?? []),
      ...(after?.keys() ?? []),
    ])) {
      const left = before?.get(target);
      const right = after?.get(target);
      if (!isDeepStrictEqual(left?.edges, right?.edges)) {
        if (!edited.has(target)) {
          incoming.set(target, new Map(prior.incoming.get(target)));
          bindings.set(target, new Set(prior.bindings.get(target)));
          edited.add(target);
        }
        const origins = incoming.get(target)!;
        if (right) origins.set(name, right.edges);
        else origins.delete(name);
        if (right?.edges.some((edge) => !edge.sideEffectOnly))
          bindings.get(target)!.add(name);
        else bindings.get(target)!.delete(name);
        touched.add(target);
      } else if (moved.has(name) && (incoming.get(target)?.size ?? 0) > 1) {
        touched.add(target);
      }
    }
  }
  for (const target of edited) {
    if (!incoming.get(target)?.size) incoming.delete(target);
    if (!bindings.get(target)?.size) bindings.delete(target);
  }

  const declarations = new Map(prior.declarations);
  const modules = new Map(prior.modules);
  for (const file of removed) {
    modules.delete(file);
    const impl = getImplementationFileName(file);
    if (impl) declarations.delete(impl);
  }
  for (const file of added) {
    const impl = getImplementationFileName(file);
    if (impl) declarations.set(impl, file);
  }
  for (const file of new Set([...touched, ...sources])) {
    const rank = order.get(file);
    if (rank === undefined) continue;
    const old = prior.modules.get(file);
    const {dependencies, referencePaths} = read(file);
    if (old && !touched.has(file)) {
      const updated = {...old, dependencies};
      if (referencePaths) updated.referencePaths = referencePaths;
      else delete updated.referencePaths;
      modules.set(file, updated);
      continue;
    }
    const origins = incoming.get(file);
    const names = [...(origins?.keys() ?? [])].sort(
      (a, b) => order.get(a)! - order.get(b)!
    );
    countWork('provenanceEntries', names.length);
    // A configured root may already have been visited by the time an
    // import supplies its first package hint. Match cold traversal.
    const hint =
      names.length && order.get(names[0])! < rank
        ? origins!.get(names[0])![0]
        : undefined;
    const record: ModuleRecord = {
      fileName: file,
      dependencies,
      ...(referencePaths && {referencePaths}),
      provenance: [],
      ...(hint?.packageName && {packageName: hint.packageName}),
      ...(hint?.packageVersion && {packageVersion: hint.packageVersion}),
    };
    if (rank < previous.rootFiles.length)
      record.provenance.push({consumerFileName: file});
    for (const importerFileName of names) {
      for (const edge of origins!.get(importerFileName)!) {
        if (edge.resolvedFileName && edge.consumerFileName) {
          addUniqueProvenance(record, {
            importerFileName,
            moduleSpecifier: edge.moduleSpecifier,
            consumerFileName: edge.consumerFileName,
          });
        }
      }
    }
    if (
      record.packageName !== old?.packageName ||
      record.packageVersion !== old?.packageVersion
    )
      sources.add(file);
    modules.set(file, record);
  }

  const unresolvedModules = previous.unresolvedModules.filter(
    (issue) => !sources.has(issue.fileName)
  );
  for (const fileName of sources)
    for (const edge of modules.get(fileName)?.dependencies ?? []) {
      if (!edge.resolvedFileName && !edge.ambient)
        unresolvedModules.push({
          fileName,
          moduleSpecifier: edge.moduleSpecifier,
        });
    }
  unresolvedModules.sort(
    (a, b) => order.get(a.fileName)! - order.get(b.fileName)!
  );
  const ordered =
    order === prior.order
      ? previous.modules.slice()
      : Array.from(order.keys(), (file) => modules.get(file)!);
  if (order === prior.order)
    for (const file of new Set([...touched, ...sources])) {
      const rank = order.get(file);
      if (rank !== undefined) ordered[rank] = modules.get(file)!;
    }
  const graph: ModuleGraph = {
    rootFiles: previous.rootFiles,
    modules: ordered,
    unresolvedModules,
    ...(fallbackCount !== undefined && {
      moduleResolutionFallbackCount: fallbackCount,
    }),
  };
  storeLookup(graph, {...traversal, incoming, modules, declarations, bindings});
  changes.set(graph, {sources, added, removed, moved, rerouted: edited});
  return graph;
}
