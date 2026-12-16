import {isDeepStrictEqual} from 'node:util';
import type {Project} from 'typescript/async';
import type {DiscoveryResult} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {ServerSynchronizationError} from './types.js';

function addContributors(files: Set<string>, result: DiscoveryResult) {
  for (const record of result.components) {
    files.add(record.declarationEvidence.fileName);
    for (const member of record.members) files.add(member.declaration.fileName);
    for (const entry of record.registrations) files.add(entry.fileName);
    for (const entry of record.memberConfigurations ?? [])
      files.add(entry.fileName);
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
  assertCurrent: () => void
) {
  const required = new Set(scope);
  let roots: Set<string> | undefined;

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
    if (!expected.size) return;
    if (result) addContributors(required, result);
    for (const [file, text] of expected) {
      assertCurrent();
      const source = await project.program.getSourceFile(file);
      if (source) {
        if (
          source.text.replace(/^\uFEFF/, '') !== text.replace(/^\uFEFF/, '')
        ) {
          throw new ServerSynchronizationError();
        }
        required.add(file);
      } else if (
        required.has(file) ||
        requiresSource?.(file) ||
        requiredRoot(file)
      ) {
        throw new ServerSynchronizationError();
      }
    }
  };
}
