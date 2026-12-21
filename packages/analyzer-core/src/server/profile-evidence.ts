import {normalize} from 'node:path';
import type {ProjectFiles} from '../project-settings/base-config.js';
import {projectPlugins} from '../project-settings/config.js';
import type {API} from 'typescript/async';
import {isDeepStrictEqual} from 'node:util';
import {readFile} from 'node:fs/promises';
import {statSync} from 'node:fs';
import {ServerSynchronizationError} from './types.js';
import {parse, type ParseError} from 'jsonc-parser';
import {countWork} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';

function stamp(file: string) {
  countWork('configLookups');
  const current = statSync(file, {bigint: true, throwIfNoEntry: false});
  return (
    current && {
      id: [
        current.dev,
        current.ino,
        current.size,
        current.mtimeNs,
        current.ctimeNs,
      ].join('/'),
      file: current.isFile(),
    }
  );
}

/** Configuration and resolution evidence is read before a new candidate
 * is watched. Seal just those paths after watch installation. An observed
 * edit carries the previous proof without touching the filesystem. */
export class ProfileVerification {
  private readonly paths = new Map<string, string | undefined>();
  readonly client: Pick<API<true>, 'readConfigFile'>;
  readonly expected: ReadonlyMap<string, string>;

  constructor(
    client: Pick<API<true>, 'readConfigFile'>,
    expected: ReadonlyMap<string, string>
  ) {
    this.client = client;
    this.expected = expected;
  }

  private readonly changes = new Map<
    string,
    {text: string; parsed: unknown; inheritance: boolean}
  >();

  async readSaved(file: string) {
    countWork('configLookups');
    return readFile(file, 'utf8');
  }

  async savedText(file: string, programText: string) {
    let saved: string;
    try {
      saved = (await this.readSaved(file)).replace(/^\uFEFF/, '');
    } catch {
      throw new ServerSynchronizationError(file);
    }
    const expected = this.expected.get(file);
    if (expected !== undefined && saved !== expected.replace(/^\uFEFF/, ''))
      throw new ServerSynchronizationError(file);
    if (saved === programText.replace(/^\uFEFF/, '')) return saved;
    const before = compilerInputs(readObject(programText));
    const parsed = readObject(saved);
    const after = compilerInputs(parsed);
    if (!before || !after || !isDeepStrictEqual(before.options, after.options))
      throw new ServerSynchronizationError(file);
    this.changes.set(normalize(file), {
      text: programText,
      parsed,
      inheritance: before.masks !== after.masks,
    });
    return saved;
  }

  /** Plugin arrays replace inherited arrays. A change to this analyzer can
   * hide an unrelated inherited entry even if the local arrays look safe. */
  async confirm(root: string, host: ProjectFiles) {
    if (!this.changes.size) return;
    if (this.changes.values().some((change) => change.inheritance)) {
      const previous: ProjectFiles = {
        ...host,
        config: (file) => {
          const current = host.config(file);
          return {
            ...current,
            text: this.changes.get(current.identity)?.text ?? current.text,
          };
        },
      };
      function others(source: ProjectFiles) {
        try {
          return projectPlugins(root, source).entries.filter(isOtherPlugin);
        } catch {
          throw new ServerSynchronizationError(root);
        }
      }
      if (!isDeepStrictEqual(others(previous), others(host)))
        throw new ServerSynchronizationError(root);
    }
    for (const [file, change] of this.changes) {
      countWork('configLookups');
      const verified = await this.client.readConfigFile(file).catch(() => {
        throw new ServerSynchronizationError(file);
      });
      if (
        verified.error ||
        !isDeepStrictEqual(verified.config, change.parsed, {
          skipPrototype: true,
        })
      )
        throw new ServerSynchronizationError(file);
    }
  }

  observe(file: string) {
    const current = stamp(file);
    if (!this.paths.has(file)) this.paths.set(file, current?.id);
    return current?.file ?? false;
  }

  seal() {
    for (const [file, before] of this.paths)
      if (stamp(file)?.id !== before)
        throw new ServerSynchronizationError(file);
  }
}

function isOtherPlugin(item: unknown) {
  return (
    !item ||
    typeof item !== 'object' ||
    !('name' in item) ||
    item.name !== 'ts7-lit-analyzer'
  );
}

function compilerInputs(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const {compilerOptions, ...root} = value as Record<string, unknown>;
  if (compilerOptions === undefined) return {options: root, masks: false};
  if (
    !compilerOptions ||
    typeof compilerOptions !== 'object' ||
    Array.isArray(compilerOptions)
  )
    return;
  const {plugins, ...options} = compilerOptions as Record<string, unknown>;
  if (plugins !== undefined) {
    if (!Array.isArray(plugins)) return;
    const others = plugins.filter(isOtherPlugin);
    if (others.length) options.plugins = others;
  }
  return {
    options: Object.keys(options).length
      ? {...root, compilerOptions: options}
      : root,
    // A later base can mask an earlier sibling even without extending it.
    masks: plugins !== undefined,
  };
}

function readObject(text: string) {
  const errors: ParseError[] = [];
  const data: unknown = parse(text.replace(/^\uFEFF/, ''), errors, {
    allowTrailingComma: true,
  });
  return errors.length ? undefined : data;
}
