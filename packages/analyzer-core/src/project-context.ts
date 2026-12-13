import type {ProjectContext} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {RegistrySession} from './session.js';

/** Internal association, deliberately absent from the public session interface. */
export const projectContext = Symbol('projectContext');

export function contextFor(session: RegistrySession): ProjectContext {
  if (!(projectContext in session)) {
    throw new Error('Template analysis requires a core registry session.');
  }

  return (session as RegistrySession & {[projectContext]: ProjectContext})[
    projectContext
  ];
}
