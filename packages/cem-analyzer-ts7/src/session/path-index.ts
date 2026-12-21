import {normalize} from 'node:path';

export function key(path: string) {
  return normalize(path).toLowerCase();
}

/** A published list of watched spellings and its two reverse indexes.
 * Folded names match notifications while exact names own subscriptions. */
export interface PathIndex<T> {
  paths: readonly string[];
  lookups: Map<string, T[]>;
  byImporter: Map<string, Set<string>>;
}

export function pathIndex<T extends {importer: string}>() {
  const paths = new Set<string>();
  const byImporter = new Map<string, Set<string>>();
  const lookups = new Map<string, T[]>();
  return {
    add(path: string | undefined, entry: T) {
      if (!path) return;
      paths.add(path);
      let names = byImporter.get(entry.importer);
      if (!names) byImporter.set(entry.importer, (names = new Set()));
      names.add(path);
      const id = key(path);
      const entries = lookups.get(id) ?? [];
      entries.push(entry);
      lookups.set(id, entries);
    },
    finish(): PathIndex<T> {
      return {paths: Object.freeze([...paths]), lookups, byImporter};
    },
  };
}

export function updateIndex<T extends {importer: string}>(
  prior: PathIndex<T>,
  patch: PathIndex<T>,
  changed: ReadonlySet<string>
): PathIndex<T> {
  if (!patch.paths.length && changed.isDisjointFrom(prior.byImporter))
    return prior;
  const lookups = new Map(prior.lookups);
  const byImporter = new Map(prior.byImporter);
  const removed = new Set<string>();
  for (const file of changed) {
    for (const path of byImporter.get(file) ?? []) removed.add(path);
    byImporter.delete(file);
  }
  const paths = new Set(prior.paths);
  for (const path of removed) {
    const retained = lookups
      .get(key(path))
      ?.filter((item) => !changed.has(item.importer));
    if (retained?.length) lookups.set(key(path), retained);
    else lookups.delete(key(path));
    // Events can arrive with folded case. A watcher, however, belongs
    // to the exact spelling used by at least one surviving importer.
    if (!retained?.some((item) => byImporter.get(item.importer)?.has(path)))
      paths.delete(path);
  }
  for (const [file, next] of patch.byImporter) byImporter.set(file, next);
  for (const [path, edges] of patch.lookups)
    lookups.set(path, [...(lookups.get(path) ?? []), ...edges]);
  for (const path of patch.paths) paths.add(path);
  return {
    paths:
      paths.size === prior.paths.length &&
      prior.paths.every((file) => paths.has(file))
        ? prior.paths
        : Object.freeze([...paths]),
    byImporter,
    lookups,
  };
}

// Identity of the immutable path lists controls subscription reuse.
type Paths = readonly string[];
const unions = new WeakMap<Paths, WeakMap<Paths, Paths>>();

export function combine(paths: Paths, additional: Paths): Paths {
  if (!additional.length) return paths;
  if (!paths.length) return additional;
  let cache = unions.get(paths);
  if (!cache) unions.set(paths, (cache = new WeakMap()));
  let result = cache.get(additional);
  if (!result) {
    const unique = new Set([...paths, ...additional]);
    result = unique.size === paths.length ? paths : Object.freeze([...unique]);
    cache.set(additional, result);
  }
  return result;
}
