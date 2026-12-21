import {dirname, isAbsolute, join, relative, resolve} from 'node:path';

export interface ProjectFiles {
  config(file: string): {identity: string; text: string};
  isFile(path: string): boolean;
  manifest(path: string): unknown;
}

function jsonPath(host: ProjectFiles, path: string) {
  if (host.isFile(path)) return path;
  if (host.isFile(path + '.json')) return path + '.json';
  return;
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// TS7 resolves config exports with require, types and node conditions. Node's
// require.resolve omits types, and its main entry may point to executable JS.
function exported(
  host: ProjectFiles,
  root: string,
  target: unknown,
  star?: string
): string | undefined {
  if (typeof target === 'string') {
    if (!target.startsWith('./')) return;
    const file = resolve(
      root,
      star === undefined ? target : target.replaceAll('*', () => star)
    );
    if (!relative(root, file).startsWith('..') && host.isFile(file))
      return file;
  } else if (Array.isArray(target)) {
    for (const entry of target) {
      const file = exported(host, root, entry, star);
      if (file) return file;
    }
  } else if (object(target)) {
    for (const [condition, value] of Object.entries(target)) {
      if (['default', 'types', 'require', 'node'].includes(condition)) {
        const file = exported(host, root, value, star);
        if (file) return file;
      }
    }
  }
  return;
}

function packageExport(
  host: ProjectFiles,
  root: string,
  target: unknown,
  key: string
) {
  if (!object(target) || !Object.keys(target).some((k) => k.startsWith('.'))) {
    return key === '.' ? exported(host, root, target) : undefined;
  }
  if (Object.hasOwn(target, key)) return exported(host, root, target[key]);
  const patterns = Object.keys(target)
    .filter((k) => k.includes('*'))
    .sort((a, b) => b.indexOf('*') - a.indexOf('*') || b.length - a.length);
  for (const pattern of patterns) {
    const [prefix, suffix] = pattern.split('*');
    if (
      key.startsWith(prefix) &&
      key.endsWith(suffix) &&
      key.length > prefix.length + suffix.length
    ) {
      return exported(
        host,
        root,
        target[pattern],
        key.slice(prefix.length, key.length - suffix.length)
      );
    }
  }
  return;
}

export function basePath(host: ProjectFiles, file: string, ref: string) {
  const directory = dirname(file);
  if (isAbsolute(ref) || ref.startsWith('.'))
    return jsonPath(host, resolve(directory, ref));
  const parts = ref.split('/');
  const name = parts.splice(0, ref.startsWith('@') ? 2 : 1).join('/');
  const subpath = parts.join('/');
  for (let root = directory; ; root = dirname(root)) {
    const path = join(root, 'node_modules', name);
    const manifest = join(path, 'package.json');
    if (host.isFile(manifest)) {
      const pkg = host.manifest(manifest);
      if (object(pkg)) {
        if (pkg.exports != null)
          return packageExport(
            host,
            path,
            pkg.exports,
            subpath ? './' + subpath : '.'
          );
        if (!subpath && typeof pkg.tsconfig === 'string') {
          const base = jsonPath(host, resolve(path, pkg.tsconfig));
          if (base) return base;
        }
      }
    }
    const candidate = join(path, subpath);
    const base = jsonPath(host, candidate);
    if (base) return base;
    if (host.isFile(join(candidate, 'tsconfig.json')))
      return join(candidate, 'tsconfig.json');
    if (root === dirname(root)) return;
  }
}
