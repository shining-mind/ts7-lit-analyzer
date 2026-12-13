import type {Project} from 'typescript/async';
import type {ProjectContext} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {openRegistry} from '../session.js';
import {createTemplateAnalysisSession} from '../template/analysis.js';
import type {ServerProject} from './types.js';

export async function prepareProject(
  context: ProjectContext,
  project: Project,
  scope: readonly string[],
  onRelease: (project: ServerProject) => void
): Promise<ServerProject> {
  const options = project.configFileName
    ? ({mode: 'consumer', configFileName: project.configFileName} as const)
    : ({mode: 'standalone', rootFiles: scope} as const);
  const registry = await openRegistry(
    {...options, currentDirectory: project.currentDirectory, eagerness: 'lazy'},
    context
  );

  const session: ServerProject = {
    templates: createTemplateAnalysisSession(registry),
    current: () => registry.current(),
    dispose: () => registry.dispose().finally(() => onRelease(session)),
  };
  return session;
}
