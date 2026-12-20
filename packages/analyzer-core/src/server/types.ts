import type {SourceRange} from '../contracts.js';
import type {RegistryView} from '../registry.js';
import type {TemplateAnalysisSession} from '../template/analysis.js';

export interface ServerProjectAssociation {
  readonly id: string;
  readonly currentDirectory: string;
  readonly configFileName?: string;
}

/** Immutable file identities for a single committed server program. */
export interface ServerProjectInputs {
  readonly metadataFiles?: readonly string[];
  readonly sources: readonly string[];
  readonly roots: readonly string[];
  readonly references: readonly string[];
  readonly configFileName?: string;
  readonly extendedConfigs: readonly string[];
}

export interface DefinitionSpans {
  readonly range: SourceRange;
  readonly identifierRange: SourceRange;
}

export interface MappedLocation extends DefinitionSpans {
  readonly fileName: string;
  readonly originalOffset: number;
}

/** An independent registry lifetime with one committed scope at a time. */
export interface ServerProject {
  readonly templates: TemplateAnalysisSession;
  /** Changes with the committed lease, independently of lazy enrichment. */
  inputs(): ServerProjectInputs | undefined;
  /** Read canonical text from this project's leased program, including dependencies. */
  sourceText(fileName: string): Promise<string | undefined>;
  /** Check syntax in isolation. Each answer corresponds to the input at the same index. */
  verifyLocations(
    fileName: string,
    text: string,
    locations: readonly MappedLocation[],
    signal?: AbortSignal
  ): Promise<readonly (DefinitionSpans | undefined)[]>;
  current(): RegistryView | undefined;
  dispose(): Promise<void>;
}

export interface ServerProjectOptions {
  /** Collect resolution fallback counts. Refresh preserves the committed setting when omitted. */
  readonly collectTiming?: boolean;
  /** Open consumers are required. Other tracked files may belong to a different project. */
  readonly expected?: ReadonlyMap<string, string>;
  /** Recheck expected paths that a configuration glob may have newly admitted. */
  readonly verifyRoots?: ReadonlySet<string>;
  /** Ask the server to update the dirty program on a synchronization retry. */
  readonly ensureProgram?: boolean;
  /** Disk removals that must also be absent on the canonical program. */
  readonly absent?: ReadonlySet<string>;
  /** Validate tentative membership before discovery. Additional expectations
   * are checked on this lease. Only inputs() supplies committed evidence. */
  inspectInputs?(
    candidate: ServerProjectInputs
  ): Promise<ReadonlyMap<string, string | undefined> | undefined>;
  /** A synchronous ownership guard checked again immediately before commit. */
  isCurrent?(): boolean;
}

export class ServerSynchronizationError extends Error {
  readonly fileName?: string;
  constructor(fileName?: string) {
    super(
      'TypeScript has not synchronized the project sources. Save or restart the TypeScript server.'
    );
    if (fileName) this.fileName = fileName;
  }
}

export interface ServerConnection {
  /** Aborted when the underlying API pipe closes, including during pending reads. */
  readonly disconnected: AbortSignal;
  defaultProject(
    fileName: string,
    signal?: AbortSignal
  ): Promise<ServerProjectAssociation | undefined>;
  openProject(
    association: ServerProjectAssociation,
    files: readonly string[],
    signal?: AbortSignal,
    options?: ServerProjectOptions
  ): Promise<ServerProject>;
  /** Replace the canonical program and scope together, retaining verified discovery. */
  refreshProject(
    project: ServerProject,
    files: readonly string[],
    signal?: AbortSignal,
    options?: ServerProjectOptions
  ): Promise<void>;
  /** A disconnected pipe cannot complete pending reads. Close its client before draining. */
  dispose(options?: {disconnected: boolean}): Promise<void>;
}
