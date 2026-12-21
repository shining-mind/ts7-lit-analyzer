import {readProgramSource} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {isDeepStrictEqual} from 'node:util';
import type {API, Project} from 'typescript/async';
import type {DiscoveryResult} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {ServerSynchronizationError, type ServerProjectInputs} from './types.js';

import {configSource} from './profile.js';
import {projectRoots} from './project.js';

const pathIndexes = new WeakMap<readonly string[], ReadonlySet<string>>();

function includes(paths: readonly string[], file: string) {
  let index = pathIndexes.get(paths);
  if (!index) {
    index = new Set(paths);
    pathIndexes.set(paths, index);
  }
  return index.has(file);
}

// A glob can lose a tracked root without a change to the project's selection.
// Use the server's parsed configuration, including unsaved edits.
function rootSelection(project: Project) {
  const {raw} = project.parsedCommandLine;
  if (!raw || typeof raw !== 'object') return;
  return {
    files: 'files' in raw ? raw.files : undefined,
    include: 'include' in raw ? raw.include : undefined,
    exclude: 'exclude' in raw ? raw.exclude : undefined,
    extends: 'extends' in raw ? raw.extends : undefined,
  };
}

/** Keep the same requirements through preflight and final discovery validation. */
export function createSourceValidator(
  project: Project,
  previous: Project | undefined,
  scope: readonly string[],
  expected: ReadonlyMap<string, string>,
  absent: ReadonlySet<string>,
  inputs: ServerProjectInputs,
  assertCurrent: () => void,
  rootCheck?: {files: ReadonlySet<string>; client: API<true>}
) {
  const required = new Set(scope);
  const sourceFor = (file: string) => {
    if (
      file === inputs.configFileName ||
      inputs.extendedConfigs.includes(file)
    ) {
      return configSource(project, file);
    }
    return readProgramSource(project.program, file);
  };
  const missing = new Set<string>();
  let configuredRoots: Set<string> | undefined;

  function requiredRoot(file: string): boolean {
    if (includes(inputs.roots, file)) return true;
    if (!previous || !project.configFileName) return false;
    const prior = projectRoots(previous);
    if (prior === inputs.roots || !includes(prior, file)) return false;
    const old = rootSelection(previous);
    const current = rootSelection(project);
    return !old || !current || isDeepStrictEqual(old, current);
  }

  return async (
    result?: DiscoveryResult,
    requiresSource?: (fileName: string) => boolean
  ): Promise<void> => {
    // Preflight and discovery share an immutable program. Revisit only
    // missing expectations. Discovery can make an absent source mandatory.
    if (result) {
      for (const file of missing) {
        assertCurrent();
        if (
          result.metadataFiles &&
          includes(result.metadataFiles, file) &&
          !includes(inputs.sources, file)
        )
          continue;
        if (requiresSource?.(file)) throw new ServerSynchronizationError(file);
      }
      return;
    }
    for (const file of absent) {
      assertCurrent();
      if (expected.has(file) || (await sourceFor(file)))
        throw new ServerSynchronizationError();
    }
    for (const [file, text] of expected) {
      assertCurrent();
      const source = await sourceFor(file);
      if (source) {
        if (
          source.text.replace(/^\uFEFF/, '') !== text.replace(/^\uFEFF/, '')
        ) {
          throw new ServerSynchronizationError(file);
        }
        continue;
      }
      if (required.has(file) || requiredRoot(file))
        throw new ServerSynchronizationError(file);
      missing.add(file);
      if (project.configFileName && rootCheck?.files.has(file)) {
        // A new glob match can be missing from both the program and its
        // cached roots. A fresh parse can veto the snapshot. Only the
        // canonical program can supply the source for analysis.
        const canonical = (name: string) =>
          project.program.getCanonicalFileName(name);
        if (!configuredRoots) {
          const config = await rootCheck.client.parseConfigFile(
            project.configFileName
          );
          assertCurrent();
          configuredRoots = new Set(config.fileNames.map(canonical));
        }

        if (configuredRoots.has(canonical(file))) {
          throw new ServerSynchronizationError(file);
        }
      }
    }
  };
}
