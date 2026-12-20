import type {ReportDestination} from './output.js';
import {readFileSync, realpathSync} from 'node:fs';
import {basePath} from './base-config.js';
import {
  getNodeValue,
  getLocation,
  parseTree,
  type ParseError,
} from 'jsonc-parser';

export type Settings = Record<string, unknown>;

export function record(value: unknown, key: string): Settings {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(key + ' must be an object');
  return value as Settings;
}

interface Plugins {
  file: string;
  entries: unknown;
}

export function readSettings(
  project: string,
  inputs: ReportDestination | undefined
) {
  const active = new Set<string>();
  const cache = new Map<string, Plugins | undefined>();
  function visit(file: string): Plugins | undefined {
    inputs?.protect(file);
    const identity = realpathSync(file);
    if (active.has(identity))
      throw new Error('Circular tsconfig extends in ' + file);
    if (cache.has(file)) return cache.get(file);
    active.add(identity);
    const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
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

          const base = basePath(file, ref);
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
    throw new Error(file + ': compilerOptions.plugins must be an array');
  const named = (name: string) =>
    entries.filter((item): item is Settings => item?.name === name);
  const analyzer = named('ts7-lit-analyzer');
  if (analyzer.length > 1)
    throw new Error(
      file + ': duplicate ts7-lit-analyzer entries in compilerOptions.plugins'
    );
  if (!analyzer.length && named('ts-lit-plugin').length)
    console.error(
      'Ignoring ts-lit-plugin settings. Rename the entry to ts7-lit-analyzer to migrate.'
    );
  return {file, settings: analyzer[0] ?? {}};
}
