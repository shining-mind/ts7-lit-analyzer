import {verifyLocations} from './locations.js';
import type {API, Project} from 'typescript/async';
import {
  suppliedSourceNames,
  type ProjectContext,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {openRegistry} from '../session.js';
import {createTemplateAnalysisSession} from '../template/analysis.js';
import type {ServerProject, ServerProjectInputs} from './types.js';

// The committed context selects the project synchronously, including while its
// predecessor is retiring. Never key evidence by a reusable native project ID.
const inputs = new WeakMap<Project, ServerProjectInputs>();

export async function captureInputs(
  project: Project
): Promise<ServerProjectInputs> {
  const cached = inputs.get(project);
  if (cached) return cached;
  const {configFileName, parsedCommandLine: config} = project;
  const parents =
    configFileName &&
    config.raw &&
    typeof config.raw === 'object' &&
    'extends' in config.raw
      ? (await project.program.getConfigFileNames()).filter(
          (file) => file !== configFileName
        )
      : [];
  const evidence = Object.freeze({
    sources: await suppliedSourceNames(project.program),
    roots: Object.freeze([...config.fileNames]),
    references: Object.freeze(
      (config.projectReferences ?? []).map((ref) => ref.path)
    ),
    extendedConfigs: Object.freeze(parents),
    ...(configFileName ? {configFileName} : {}),
  });
  inputs.set(project, evidence);
  return evidence;
}

export async function prepareProject(
  client: API<true>,
  context: ProjectContext,
  project: Project,
  scope: readonly string[],
  collectTiming: boolean,
  onRelease: (project: ServerProject) => void
): Promise<ServerProject> {
  const options = project.configFileName
    ? ({mode: 'consumer', configFileName: project.configFileName} as const)
    : ({mode: 'standalone', rootFiles: scope} as const);
  const registry = await openRegistry(
    {
      ...options,
      collectTiming,
      currentDirectory: project.currentDirectory,
      eagerness: 'lazy',
    },
    context
  );

  const session: ServerProject = {
    templates: createTemplateAnalysisSession(registry),
    current: () => registry.current(),
    inputs() {
      const current = context.supplied?.project;
      const base =
        current && registry.current() ? inputs.get(current) : undefined;
      const metadataFiles = context.committedResult?.metadataFiles;
      return base && metadataFiles ? {...base, metadataFiles} : base;
    },
    async verifyLocations(fileName, text, locations, signal) {
      const view = registry.current();
      if (!view) {
        throw new Error('Server project is inactive.');
      }

      return context.read(view, async (access) => {
        const results = await verifyLocations(
          client,
          access.program,
          fileName,
          text,
          locations,
          signal
        );
        access.assertCurrent();
        signal?.throwIfAborted();
        if (registry.current() !== view) {
          throw new DOMException(
            'The registry view was superseded.',
            'AbortError'
          );
        }

        return results;
      });
    },
    async sourceText(fileName) {
      const view = registry.current();
      if (!view) throw new Error('Server project is inactive.');
      return context.read(view, async (access) => {
        const source = await access.program.getSourceFile(fileName);
        access.assertCurrent();
        return source?.text;
      });
    },
    dispose: () => registry.dispose().finally(() => onRelease(session)),
  };
  return session;
}
