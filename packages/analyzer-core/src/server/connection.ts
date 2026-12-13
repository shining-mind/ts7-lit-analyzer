import {randomUUID} from 'node:crypto';
import type {API, Project} from 'typescript/async';
import {ProjectContext} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {
  ServerProjectAssociation,
  ServerConnection,
  ServerProject,
} from './types.js';
import {openPipe} from './pipe.js';
import {prepareProject} from './project.js';

export type {
  ServerConnection,
  ServerProject,
  ServerProjectAssociation,
} from './types.js';

/** Attach to an existing TS7 API pipe. The caller owns the server lifecycle. */
export async function connectToServer(pipe: string): Promise<ServerConnection> {
  if (typeof pipe !== 'string' || !pipe.trim()) {
    throw new Error('A TypeScript API pipe is required.');
  }

  const {client, disconnected} = await openPipe(pipe);
  return new ServerConnectionImpl(client, disconnected);
}

/** The server owns document synchronization. Each project adopts a separate snapshot lease. */
class ServerConnectionImpl implements ServerConnection {
  private readonly client: API<true>;
  private readonly epoch = randomUUID();
  private readonly projects = new Set<ServerProject>();
  private readonly pending = new Set<Promise<unknown>>();
  private closing: Promise<void> | undefined;

  readonly disconnected: AbortSignal;

  constructor(client: API<true>, disconnected: AbortSignal) {
    this.disconnected = disconnected;
    this.client = client;
  }

  defaultProject(fileName: string, signal?: AbortSignal) {
    return this.track(async () => {
      this.check(signal);
      const snapshot = await this.client.getCurrentLanguageServerSnapshot();
      let association;
      try {
        const project = await snapshot.getDefaultProjectForFile(fileName);
        association = project && this.association(project);
      } finally {
        await snapshot.dispose();
      }
      this.check(signal);
      return association;
    });
  }

  openProject(
    association: ServerProjectAssociation,
    files: readonly string[],
    signal?: AbortSignal,
    options?: {collectTiming: boolean}
  ): Promise<ServerProject> {
    const scope = [...new Set(files)];
    return this.track(async () => {
      this.check(signal);
      const [first] = scope;
      if (!first) throw new Error('A server project requires a source file.');
      const snapshot = await this.client.getCurrentLanguageServerSnapshot();
      let context: ProjectContext | undefined;
      try {
        const project = await snapshot.getDefaultProjectForFile(first);
        if (!project || this.association(project).id !== association.id) {
          throw new Error('Server project association changed.');
        }
        for (const file of scope.slice(1)) {
          this.check(signal);
          if (
            (await snapshot.getDefaultProjectForFile(file))?.id !== project.id
          ) {
            throw new Error('Server project association changed.');
          }
        }
        this.check(signal);
        context = new ProjectContext(this.client, 0, {
          snapshot,
          project,
          scope,
        });
        const result = await prepareProject(
          context,
          project,
          scope,
          options?.collectTiming ?? false,
          (released) => this.projects.delete(released)
        );
        this.check(signal);
        this.projects.add(result);
        return result;
      } catch (error) {
        if (context) await context.dispose();
        else await snapshot.dispose();
        throw error;
      }
    });
  }

  private association(project: Project): ServerProjectAssociation {
    if (
      typeof project.id !== 'string' ||
      !project.id ||
      typeof project.currentDirectory !== 'string' ||
      !project.currentDirectory
    ) {
      throw new Error('The server returned an invalid project identity.');
    }

    return {
      id: JSON.stringify([this.epoch, project.id]),
      currentDirectory: project.currentDirectory,
      ...(project.configFileName
        ? {configFileName: project.configFileName}
        : {}),
    };
  }

  private check(signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (this.closing) throw new Error('Server connection is closing.');
  }

  private async track<T>(operation: () => Promise<T>): Promise<T> {
    const work = operation();
    this.pending.add(work);
    try {
      return await work;
    } finally {
      this.pending.delete(work);
    }
  }

  dispose(options?: {disconnected: boolean}): Promise<void> {
    this.closing ??= this.close(options?.disconnected ?? false);
    return this.closing;
  }

  private async close(disconnected: boolean): Promise<void> {
    // The async SDK may keep a JSON-RPC request pending after the server exits.
    // Closing our client rejects these requests. A live pipe drains normally.
    const interrupted = disconnected
      ? Promise.allSettled([this.client.close()])
      : undefined;
    const draining = [...this.projects].map((project) => project.dispose());
    try {
      const [, results] = await Promise.all([
        Promise.allSettled(this.pending),
        Promise.allSettled(draining),
      ]);
      for (const result of results)
        if (result.status === 'rejected') throw result.reason;
    } finally {
      if (interrupted) await interrupted;
      else await this.client.close();
    }
  }
}
