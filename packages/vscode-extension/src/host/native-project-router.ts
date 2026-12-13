import {transportFailed} from './transport.js';
import {setTimeout as delay} from 'node:timers/promises';
import type {ServerProjectAssociation} from '@ts7-lit-analyzer/analyzer-core/server';
import type {TrackedDocument} from './documents.js';
import type {NativeConnection} from './native-connection.js';
import type {HostProjectAssociation, ProjectRouter} from './project-router.js';

export interface NativeProjectAssociation extends HostProjectAssociation {
  readonly project: ServerProjectAssociation;
}

/** Resolve through the current TypeScript project service, including inferred projects. */
export class NativeProjectRouter implements ProjectRouter {
  private readonly owner: Pick<NativeConnection, 'current'> &
    Partial<Pick<NativeConnection, 'disconnected'>>;

  constructor(
    owner: Pick<NativeConnection, 'current'> &
      Partial<Pick<NativeConnection, 'disconnected'>>
  ) {
    this.owner = owner;
  }

  async associate(
    document: TrackedDocument
  ): Promise<NativeProjectAssociation> {
    const connection = this.owner.current();
    if (!connection)
      throw new Error('TypeScript native-preview is unavailable.');
    let project;
    for (const wait of [0, 40, 100, 250]) {
      if (wait) await delay(wait);
      if (this.owner.current() !== connection) break;
      try {
        project = await connection.defaultProject(document.fileName);
      } catch (error) {
        if (transportFailed(error)) this.owner.disconnected?.(connection);
        throw error;
      }
      if (project) break;
    }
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
