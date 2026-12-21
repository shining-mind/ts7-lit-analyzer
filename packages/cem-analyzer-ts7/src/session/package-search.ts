import {basename, dirname, resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {countWork} from '../work.js';

// These paths are subscriptions, never an alternative way of finding a
// declaration. The entry can live outside the package, or under a second
// package.json which masks the manifest that routed the bare specifier.
export function packageName(specifier: string) {
  return /^(?:@[a-z\d_~-][\w.~-]*\/)?[a-z\d_~-][\w.~-]*(?=\/|$)/i.exec(
    specifier
  )?.[0];
}

function ownersFor(
  name: string,
  directory: string,
  exists: (path: string) => boolean
) {
  const paths: string[] = [];
  // A newly installed, closer package can shadow an unchanged declaration.
  // Subscribe to the first missing directory of each candidate instead of
  // creating a watcher for each absent package in a deep dependency tree.
  for (let dir = directory; ; dir = dirname(dir)) {
    if (basename(dir) !== 'node_modules') {
      let path = dir;
      for (const part of ['node_modules', ...name.split('/'), 'package.json']) {
        path = resolve(path, part);
        if (!exists(path)) break;
      }
      paths.push(path);
      if (basename(path) === 'package.json' && exists(path)) break;
    }
    if (dirname(dir) === dir) break;
  }
  return paths;
}

// A bare name can refer back to the importing package's exports. An
// internal #name also reads the importer's package.json. A nested manifest
// beside a declaration need not be the manifest that routed the request.
function packageScope(directory: string, exists: (name: string) => boolean) {
  const paths: string[] = [];
  for (
    let dir = directory;
    basename(dir) !== 'node_modules';
    dir = dirname(dir)
  ) {
    const manifest = resolve(dir, 'package.json');
    paths.push(manifest);
    if (exists(manifest) || dir === dirname(dir)) break;
  }
  return paths;
}

interface Search {
  paths: readonly string[];
  owners: number;
}

export interface PackageSearches {
  readonly queries: ReadonlyMap<string, Search>;
  readonly byImporter: ReadonlyMap<string, ReadonlySet<string>>;
}

/** Package location depends on the importing directory and the package
 * root, including for different subpaths. Only carry evidence over an
 * uninterrupted observation. Releasing the last use forgets the search. */
export function packageSearches(
  previous?: PackageSearches,
  changed?: ReadonlySet<string>
) {
  const queries = new Map(previous?.queries);
  const byImporter = new Map(previous?.byImporter);
  for (const importer of changed ?? []) {
    for (const id of byImporter.get(importer) ?? []) {
      const known = queries.get(id)!;
      if (known.owners === 1) queries.delete(id);
      else queries.set(id, {...known, owners: known.owners - 1});
    }
    byImporter.delete(importer);
  }

  const checked = new Map<string, boolean>();
  function exists(path: string) {
    const cached = checked.get(path);
    if (cached !== undefined) return cached;
    countWork('packageProbes');
    const present = existsSync(path);
    checked.set(path, present);
    return present;
  }

  return {
    result: {queries, byImporter},
    importer(file: string) {
      const dir = dirname(file);
      const uses = new Set<string>();
      return (name?: string) => {
        const id = JSON.stringify([dir, name]);
        const known = queries.get(id);
        if (uses.has(id)) return known!.paths;
        const paths =
          known?.paths ??
          previous?.queries.get(id)?.paths ??
          (name ? ownersFor(name, dir, exists) : packageScope(dir, exists));
        if (!uses.size) byImporter.set(file, uses);
        uses.add(id);
        queries.set(id, {paths, owners: (known?.owners ?? 0) + 1});
        return paths;
      };
    },
  };
}
