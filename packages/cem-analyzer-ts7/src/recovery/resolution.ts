import {dirname, resolve} from 'node:path';
import {ModuleKind} from 'typescript/async';
import {
  getImplementationFileName,
  type ModuleDependency,
} from '../graph/module-graph.js';
import {json, local, object, type Artifacts} from './artifacts.js';

function select(value: unknown, conditions: Set<string>): string | undefined {
  if (typeof value === 'string') return value;
  if (object(value)) {
    for (const [key, entry] of Object.entries(value)) {
      if (conditions.has(key)) return select(entry, conditions);
    }
  }
  return;
}

export function entry(
  store: Artifacts,
  edge: ModuleDependency,
  custom: readonly string[]
) {
  const {resolvedFileName: file, moduleSpecifier: specifier} = edge;
  const name =
    edge.packageName ??
    specifier
      .split('/')
      .slice(0, specifier.startsWith('@') ? 2 : 1)
      .join('/');
  if (
    !file ||
    !name ||
    !(specifier === name || specifier.startsWith(name + '/'))
  )
    return;
  const path = edge.resolutionInputs?.[0];
  if (!path) return;
  const root = dirname(path);
  const input = store.read(root, path);
  if (input.status !== 'read') return;
  const pkg = json(input.text);
  if (!pkg || pkg.name !== name) return;
  const subpath = '.' + specifier.slice(name.length);
  const conditions = new Set([
    'default',
    ...custom.filter((condition) => condition !== 'types'),
    edge.resolutionMode === ModuleKind.CommonJS ? 'require' : 'import',
  ]);
  let runtime: string | undefined;
  let absent = false;
  if (pkg.exports !== undefined) {
    const table = pkg.exports;
    let target: unknown = table;
    let replace = '';
    if (object(table) && Object.keys(table).some((k) => k.startsWith('.'))) {
      target = table[subpath];
      if (target === undefined) {
        const pattern = Object.keys(table)
          .filter((k) => k.includes('*'))
          .sort(
            (a, b) => b.indexOf('*') - a.indexOf('*') || b.length - a.length
          )
          .find((k) => {
            const [start, end] = k.split('*');
            return subpath.startsWith(start) && subpath.endsWith(end);
          });
        if (pattern) {
          replace = subpath.slice(
            pattern.indexOf('*'),
            subpath.length - (pattern.length - pattern.indexOf('*') - 1)
          );
          target = table[pattern];
        }
      }
    }
    const runtimeTarget = select(target, conditions);
    const types = select(target, new Set([...conditions, 'types']));
    const declared = types && local(root, root, types.replaceAll('*', replace));
    if (declared !== file && declared !== getImplementationFileName(file))
      return;
    if (runtimeTarget?.startsWith('./'))
      runtime = local(root, root, runtimeTarget.replaceAll('*', replace));
    absent = object(target) && Object.keys(target).every((k) => k === 'types');
  } else {
    const main = subpath === '.' ? pkg.main : subpath;
    if (typeof main === 'string') runtime = local(root, root, main);
    else if (resolve(root, 'index.d.ts') === file)
      runtime = resolve(root, 'index.js');
    else absent = main === undefined;
  }
  if (runtime && !/\.[cm]?js$/.test(runtime)) runtime = undefined;
  return {
    root,
    pkg,
    runtime,
    absent,
  };
}
