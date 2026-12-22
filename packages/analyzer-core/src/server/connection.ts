import {isDeepStrictEqual} from 'node:util';
import {NodeFlags} from 'typescript/ast';
import {normalize} from 'node:path';
import {randomUUID} from 'node:crypto';
import type {API, Project, Snapshot} from 'typescript/async';
import {
  readProgramSource,
  ProjectContext,
  countWork,
  withAnalyzerWork,
  type SuppliedProgram,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {
  ServerProjectAssociation,
  ServerConnection,
  ServerProject,
  ServerProjectOptions,
  ServerProjectInputs,
} from './types.js';
import {ServerSynchronizationError} from './types.js';
import {createSourceValidator} from './synchronization.js';
import {ProfileVerification} from './profile-evidence.js';
import {openPipe} from './pipe.js';
import {
  prepareProject,
  prepareManifestRefresh,
  captureInputs,
} from './project.js';

export type {AnalyzerWork} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
export type {PreparedNames} from '../template/analysis.js';
export {ServerSynchronizationError} from './types.js';

export type {
  DefinitionSpans,
  MappedLocation,
  ServerConnection,
  ServerProject,
  ServerProjectOptions,
  ServerProjectInputs,
  ServerProjectAssociation,
  StartupMarkup,
  StartupMarkupQuery,
} from './types.js';

function sameConfiguration(
  current: ServerProjectInputs,
  prior: ServerProjectInputs
) {
  return (
    current === prior ||
    (current.configFileName === prior.configFileName &&
      current.ruleProfile?.key === prior.ruleProfile?.key &&
      current.configResolutionFiles === prior.configResolutionFiles &&
      isDeepStrictEqual(current.roots, prior.roots) &&
      isDeepStrictEqual(current.references, prior.references) &&
      isDeepStrictEqual(current.extendedConfigs, prior.extendedConfigs))
  );
}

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
  private readonly projects = new Map<
    ServerProject,
    {
      context: ProjectContext;
      association: ServerProjectAssociation;
      stylesheet?: string;
    }
  >();
  private readonly stylesheetClaims = new Set<string>();
  private readonly pending = new Set<Promise<unknown>>();
  private closing: Promise<void> | undefined;

  readonly disconnected: AbortSignal;
  readonly withWork = withAnalyzerWork;

  constructor(client: API<true>, disconnected: AbortSignal) {
    this.disconnected = disconnected;
    this.client = client;
  }

  defaultProject(fileName: string, signal?: AbortSignal) {
    return this.track(async () => {
      this.check(signal);
      countWork('defaultProjects');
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

  openStylesheetProject(
    configFileName: string,
    signal?: AbortSignal,
    options?: ServerProjectOptions
  ): Promise<ServerProject> {
    const config = normalize(configFileName);
    return this.track(async () => {
      this.check(signal);
      if (this.stylesheetClaims.has(config))
        throw new Error('The stylesheet project is already open.');
      this.stylesheetClaims.add(config);
      const release = async () => {
        try {
          if (!this.closing && !this.disconnected.aborted) {
            const snapshot = await this.client.getCurrentLanguageServerSnapshot(
              {closeProjects: [config]}
            );
            await snapshot.dispose();
          }
        } finally {
          this.stylesheetClaims.delete(config);
        }
      };
      let context: ProjectContext | undefined;
      try {
        const supplied = await this.stylesheetSnapshot(config, signal, options);
        context = new ProjectContext(this.client, 0, supplied);
        const project = await prepareProject(
          this.client,
          context,
          supplied.project,
          [],
          false,
          async (released) => {
            this.projects.delete(released);
            await release();
          }
        );
        supplied.assertCurrent?.();
        this.projects.set(project, {
          context,
          association: this.association(supplied.project),
          stylesheet: config,
        });
        return project;
      } catch (error) {
        try {
          await context?.dispose();
        } finally {
          await release();
        }
        throw error;
      }
    });
  }

  refreshStylesheetProject(
    project: ServerProject,
    signal?: AbortSignal,
    options?: ServerProjectOptions
  ) {
    return this.track(async () => {
      this.check(signal);
      const owner = this.projects.get(project);
      const config = owner?.stylesheet;
      if (!owner || !config)
        throw new Error('The stylesheet project is inactive.');
      return owner.context.refresh(
        (base) => this.stylesheetSnapshot(config, signal, options, base),
        signal ? {signal} : {}
      );
    });
  }

  private async stylesheetSnapshot(
    config: string,
    signal?: AbortSignal,
    options?: ServerProjectOptions,
    base?: Snapshot
  ): Promise<SuppliedProgram> {
    const assertCurrent = () => {
      this.check(signal);
      if (options?.isCurrent && !options.isCurrent()) {
        throw new DOMException(
          'The stylesheet project was superseded.',
          'AbortError'
        );
      }
    };
    assertCurrent();
    const prior = base
      ?.getProjects()
      .find(
        ({configFileName}) =>
          configFileName && normalize(configFileName) === config
      );
    const snapshot = await this.client.getCurrentLanguageServerSnapshot(
      {
        ...(!base && {openProjects: [config]}),
        ensurePrograms: prior ? [prior.id] : true,
      },
      base
    );
    try {
      assertCurrent();
      const project = snapshot
        .getProjects()
        .find(
          ({configFileName}) =>
            configFileName && normalize(configFileName) === config
        );
      if (!project || (prior && prior.id !== project.id))
        throw new ServerSynchronizationError(undefined, 'association');
      const expected = new Map(options?.expected);
      const verification = new ProfileVerification(this.client, expected);
      const inputs = await captureInputs(project, undefined, verification);
      verification.seal();
      const validate = createSourceValidator(
        project,
        prior,
        [],
        expected,
        new Set(options?.absent),
        inputs,
        assertCurrent,
        options?.verifyRoots && {
          files: new Set(options.verifyRoots),
          client: this.client,
        }
      );
      await validate();
      assertCurrent();
      return {
        snapshot,
        project,
        scope: [],
        indexOnly: true,
        assertCurrent,
        validate,
        ...(options?.metadataOverlays && {
          metadataOverlays: options.metadataOverlays,
        }),
      };
    } catch (error) {
      await snapshot.dispose();
      throw error;
    }
  }

  openProject(
    association: ServerProjectAssociation,
    files: readonly string[],
    signal?: AbortSignal,
    options?: ServerProjectOptions
  ): Promise<ServerProject> {
    const owner = {...association};
    const acquire = this.acquisition(owner, files, signal, options);
    return this.track(async () => {
      const supplied = await acquire();
      const context = new ProjectContext(this.client, 0, supplied);
      try {
        const result = await prepareProject(
          this.client,
          context,
          supplied.project,
          supplied.scope,
          options?.collectTiming ?? false,
          (released) => {
            this.projects.delete(released);
          },
          options?.preloadManifests
        );
        supplied.assertCurrent?.();
        this.projects.set(result, {context, association: owner});
        return result;
      } catch (error) {
        await context.dispose();
        throw error;
      }
    });
  }

  refreshProject(
    project: ServerProject,
    files: readonly string[],
    signal?: AbortSignal,
    options?: ServerProjectOptions
  ): Promise<void> {
    return this.track(async () => {
      this.check(signal);
      const owner = this.projects.get(project);
      if (!owner)
        throw new Error(
          'Server project is inactive or belongs to a different connection.'
        );
      const acquire = this.acquisition(
        owner.association,
        files,
        signal,
        options
      );
      let candidate: SuppliedProgram | undefined;
      let predecessor: SuppliedProgram | undefined;
      try {
        await owner.context.refresh(
          async (base) => {
            predecessor = owner.context.supplied;
            candidate = await acquire(base);
            return candidate;
          },
          {
            ...(signal && {signal}),
            observedEdit: !!options?.documentEdit,
          }
        );
      } finally {
        const committed = owner.context.supplied;
        if (
          candidate &&
          committed?.snapshot === candidate.snapshot &&
          committed.project === candidate.project
        ) {
          const change = owner.context.observedTransition;
          prepareManifestRefresh.get(project)?.(
            candidate,
            options?.preloadManifests,
            predecessor,
            !!change?.stableInputs && change.impact !== 'shared'
          );
        }
      }
    });
  }

  private acquisition(
    association: ServerProjectAssociation,
    files: readonly string[],
    signal?: AbortSignal,
    options?: ServerProjectOptions
  ): (base?: Snapshot) => Promise<SuppliedProgram> {
    const scope = [...new Set(files)];
    const expected = new Map(options?.expected);
    const rootCheck = options?.verifyRoots && {
      files: new Set(options.verifyRoots),
      client: this.client,
    };
    const absent = new Set(options?.absent);
    const resolutionChanges = new Set(options?.resolutionChanges);
    const collectTiming = options?.collectTiming;
    const assertCurrent = () => {
      this.check(signal);
      if (options?.isCurrent && !options.isCurrent()) {
        throw new DOMException(
          'Server project request was superseded.',
          'AbortError'
        );
      }
    };
    return async (base) => {
      assertCurrent();
      const [first] = scope;
      if (!first) throw new Error('A server project requires a source file.');
      const prior = options?.ensureProgram
        ? base
            ?.getProjects()
            .find(
              (candidate) => this.association(candidate).id === association.id
            )
        : undefined;
      countWork('acquisitions');
      const snapshot = await this.client.getCurrentLanguageServerSnapshot(
        options?.ensureProgram
          ? {ensurePrograms: prior ? [prior.id] : true}
          : undefined,
        base
      );
      try {
        assertCurrent();
        countWork('ownerChecks');
        const project = await snapshot.getDefaultProjectForFile(first);
        if (!project && expected.has(first))
          throw new ServerSynchronizationError();
        if (
          !project ||
          this.association(project).id !== association.id ||
          project.configFileName !== association.configFileName ||
          project.currentDirectory !== association.currentDirectory
        ) {
          throw new ServerSynchronizationError(undefined, 'association');
        }
        for (const file of scope.slice(1)) {
          assertCurrent();
          countWork('ownerChecks');
          const other = await snapshot.getDefaultProjectForFile(file);
          if (!other && expected.has(file))
            throw new ServerSynchronizationError();
          if (other?.id !== project.id)
            throw new ServerSynchronizationError(undefined, 'association');
        }
        const previous = base?.getProject(project.id);
        const verification = new ProfileVerification(this.client, expected);
        const candidate = await captureInputs(
          project,
          options?.documentEdit &&
            options.isCurrent &&
            !rootCheck &&
            !resolutionChanges.size &&
            !absent.size &&
            !options.ensureProgram
            ? previous
            : undefined,
          verification
        );
        assertCurrent();
        const extra = await options?.inspectInputs?.(candidate);
        assertCurrent();
        verification.seal();

        for (const [file, text] of extra ?? []) {
          if (expected.has(file) || absent.has(file)) continue;
          if (text === undefined) absent.add(file);
          else expected.set(file, text);
        }
        const validate = createSourceValidator(
          project,
          previous,
          scope,
          expected,
          absent,
          candidate,
          assertCurrent,
          rootCheck
        );
        await validate();
        assertCurrent();
        const edit = options?.documentEdit;
        const text = edit && expected.get(edit.fileName);
        const others = (edit?.others ?? []).flatMap((item) => {
          const value = expected.get(item.fileName);
          return value === undefined ? [] : [{...item, text: value}];
        });
        const local =
          edit &&
          others.length === (edit.others?.length ?? 0) &&
          text !== undefined &&
          previous &&
          options?.isCurrent &&
          !rootCheck &&
          !resolutionChanges.size &&
          !absent.size &&
          !options.ensureProgram &&
          sameConfiguration(candidate, await captureInputs(previous));
        if (local && edit.beforeSyntaxRecovery) {
          const changed = await readProgramSource(
            project.program,
            edit.fileName
          );
          if (
            changed &&
            changed.flags & NodeFlags.ThisNodeOrAnySubNodesHasError
          ) {
            await edit.beforeSyntaxRecovery();
            assertCurrent();
          }
        }
        return {
          snapshot,
          project,
          scope,
          ...(local && {
            documentEdit: {
              fileName: edit.fileName,
              previousText: edit.previousText,
              baseSnapshotId: edit.baseSnapshotId,
              ...(edit.observation && {observation: edit.observation}),
              text,
              others,
            },
          }),
          ...(resolutionChanges.size && {resolutionChanges}),
          ...(collectTiming !== undefined ? {collectTiming} : {}),
          metadataOverlays: new Map(
            options?.metadataOverlays ?? options?.expected
          ),
          metadataChanged() {
            throw new ServerSynchronizationError();
          },
          assertCurrent,
          validate,
        };
      } catch (error) {
        await snapshot.dispose();
        throw error;
      }
    };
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
    if (this.closing || this.disconnected.aborted) {
      throw new Error('Server connection is closing.');
    }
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
    const draining = [...this.projects.keys()].map((project) =>
      project.dispose()
    );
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
