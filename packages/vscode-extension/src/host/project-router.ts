import type {ServerProjectAssociation} from '@ts7-lit-analyzer/analyzer-core/server';
import type {TrackedDocument} from './documents.js';

export interface HostProjectAssociation {
  project?: ServerProjectAssociation;
  key: string;
  kind: 'configured' | 'inferred';
  currentDirectory: string;
  workspaceFolder?: string;
  configFileName?: string;
}

/** Associates a tracked document with the identity of its analysis project. */
export interface ProjectRouter {
  associate(document: TrackedDocument): Promise<HostProjectAssociation>;
}
