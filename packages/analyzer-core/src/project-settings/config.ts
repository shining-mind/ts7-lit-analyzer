import {basePath, type ProjectFiles} from './base-config.js';
import {
  getNodeValue,
  getLocation,
  parseTree,
  type ParseError,
} from 'jsonc-parser';

// The CLI can show input details. The editor logs only the known reason.
export class ProfileError extends Error {
  readonly reason: string;
  constructor(reason: string, detail = reason) {
    super(detail);
    this.reason = reason;
  }
}

export type Settings = Record<string, unknown>;

export function record(value: unknown, key: string): Settings {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ProfileError(
      key === 'rules'
        ? 'rules must be an object'
        : 'Invalid project configuration',
      key + ' must be an object'
    );
  return value as Settings;
}

interface Plugins {
  file: string;
  entries: unknown;
}

export function projectPlugins(project: string, host: ProjectFiles) {
  const active = new Set<string>();
  const cache = new Map<string, Plugins | undefined>();
  function visit(file: string): Plugins | undefined {
    if (cache.has(file)) return cache.get(file);
    const {identity, text: raw} = host.config(file);
    if (active.has(identity))
      throw new Error('Circular tsconfig extends in ' + file);
    active.add(identity);
    const text = raw.replace(/^\uFEFF/, '');
    const errors: ParseError[] = [];
    const root = parseTree(text, errors, {allowTrailingComma: true});
    // TS7 decides whether unrelated compiler errors prevent opening the project.
    for (const error of errors) {
      const location = getLocation(text, error.offset);
      if (location.matches(['compilerOptions', 'plugins'])) {
        const lines = text.slice(0, error.offset).split(/\r\n?|\n/);
        throw new Error(
          file +
            ':' +
            lines.length +
            ':' +
            (lines.at(-1)!.length + 1) +
            ' invalid compilerOptions.plugins'
        );
      }
    }
    let effective: Plugins | undefined;
    if (root?.type === 'object') {
      // Evaluate the full object so the last duplicate key wins as in TS7.
      const config = record(getNodeValue(root), file);
      const refs = config.extends;
      if (refs !== undefined) {
        for (const ref of Array.isArray(refs) ? refs : [refs]) {
          if (typeof ref !== 'string' || !ref) {
            throw new Error(
              `${file}: invalid extends reference ${JSON.stringify(ref)}`
            );
          }

          const base = basePath(host, file, ref);
          if (!base) {
            throw new Error(
              `${file}: cannot resolve extends ${JSON.stringify(ref)}`
            );
          }

          effective = visit(base) ?? effective;
        }
      }

      const compiler = config.compilerOptions;
      if (compiler && typeof compiler === 'object' && 'plugins' in compiler) {
        effective = {file, entries: compiler.plugins};
      }
    }
    active.delete(identity);
    cache.set(file, effective);
    return effective;
  }
  const source = visit(project);
  const file = source?.file ?? project;
  const entries = source ? source.entries : [];
  if (!Array.isArray(entries))
    throw new ProfileError(
      'compilerOptions.plugins must be an array',
      file + ': compilerOptions.plugins must be an array'
    );
  return {file, entries};
}

export function projectSettings(project: string, host: ProjectFiles) {
  const {file, entries} = projectPlugins(project, host);
  const named = (name: string) =>
    entries.filter((item): item is Settings => item?.name === name);
  const analyzer = named('ts7-lit-analyzer');
  if (analyzer.length > 1)
    throw new ProfileError(
      'Duplicate ts7-lit-analyzer entries in compilerOptions.plugins',
      file + ': duplicate ts7-lit-analyzer entries in compilerOptions.plugins'
    );
  return {
    file,
    settings: analyzer[0] ?? {},
    legacy: !analyzer.length && named('ts-lit-plugin').length > 0,
  };
}
