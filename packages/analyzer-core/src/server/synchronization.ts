import {isDeepStrictEqual} from 'node:util';
import type {API, Project} from 'typescript/async';
import type {DiscoveryResult} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {ServerSynchronizationError, type ServerProjectInputs} from './types.js';

function addContributors(files: Set<string>, result: DiscoveryResult) {
  for (const record of result.components) {
    files.add(record.declarationEvidence.fileName);
    for (const member of record.members) files.add(member.declaration.fileName);
    for (const entry of record.registrations) files.add(entry.fileName);
    for (const entry of record.memberConfigurations ?? [])
      files.add(entry.fileName);
    for (const entry of record.eventDispatches ?? []) files.add(entry.fileName);
    for (const entry of record.documentationEvidence ?? [])
      files.add(entry.fileName);
    for (const entry of record.consumerProvenance ?? [])
      files.add(entry.module);
  }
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
  const sourceFor = (file: string) =>
    file === inputs.configFileName || inputs.extendedConfigs.includes(file)
      ? project.program.getConfigSourceFile(file)
      : project.program.getSourceFile(file);
  let roots: Set<string> | undefined;
  let configuredRoots: Set<string> | undefined;

  function requiredRoot(file: string): boolean {
    if (!roots) {
      roots = new Set(project.parsedCommandLine.fileNames);
      if (previous && project.configFileName) {
        const old = rootSelection(previous);
        const current = rootSelection(project);
        if (!old || !current || isDeepStrictEqual(old, current)) {
          for (const name of previous.parsedCommandLine.fileNames)
            roots.add(name);
        }
      }
    }
    return roots.has(file);
  }

  return async (
    result?: DiscoveryResult,
    requiresSource?: (fileName: string) => boolean
  ): Promise<void> => {
    for (const file of absent) {
      assertCurrent();
      if (expected.has(file) || (await sourceFor(file)))
        throw new ServerSynchronizationError();
    }
    if (!expected.size) return;
    if (result) addContributors(required, result);
    for (const [file, text] of expected) {
      assertCurrent();
      if (
        result?.metadataFiles?.includes(file) &&
        !inputs.sources.includes(file)
      )
        continue;
      const source = await sourceFor(file);
      if (source) {
        if (
          source.text.replace(/^\uFEFF/, '') !== text.replace(/^\uFEFF/, '')
        ) {
          throw new ServerSynchronizationError(file);
        }
        required.add(file);
      } else if (
        required.has(file) ||
        requiresSource?.(file) ||
        requiredRoot(file)
      ) {
        throw new ServerSynchronizationError(file);
      } else if (project.configFileName && rootCheck?.files.has(file)) {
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
