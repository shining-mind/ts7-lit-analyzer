import type {ServerProjectAssociation} from '@ts7-lit-analyzer/analyzer-core/server';
import type {TrackedDocument} from './documents.js';
import type {NativeConnection} from './native-connection.js';
import type {HostProjectAssociation, ProjectRouter} from './project-router.js';

export interface NativeProjectAssociation extends HostProjectAssociation {
  readonly project: ServerProjectAssociation;
}

/** Resolve through the current TypeScript project service, including inferred projects. */
export class NativeProjectRouter implements ProjectRouter {
  private readonly owner: Pick<NativeConnection, 'current'>;

  constructor(owner: Pick<NativeConnection, 'current'>) {
    this.owner = owner;
  }

  async associate(
    document: TrackedDocument
  ): Promise<NativeProjectAssociation> {
    const connection = this.owner.current();
    if (!connection)
      throw new Error('TypeScript native-preview is unavailable.');
    const project = await connection.defaultProject(document.fileName);
    if (connection !== this.owner.current())
      throw new Error('TypeScript connection was superseded.');
    if (!project)
      throw new Error(`No TypeScript project for ${document.fileName}.`);
    const {workspaceFolder} = document;
    const {configFileName, currentDirectory} = project;
    return {
      key: JSON.stringify([workspaceFolder, project.id]),
      project,
      kind: configFileName ? 'configured' : 'inferred',
      currentDirectory,
      ...(workspaceFolder ? {workspaceFolder} : {}),
      ...(configFileName ? {configFileName} : {}),
    };
  }
}
