import type {RegistryView} from '../registry.js';
import type {TemplateAnalysisSession} from '../template/analysis.js';

export interface ServerProjectAssociation {
  readonly id: string;
  readonly currentDirectory: string;
  readonly configFileName?: string;
}

/** An independent registry lifetime with one committed scope at a time. */
export interface ServerProject {
  readonly templates: TemplateAnalysisSession;
  /** Read canonical text from this project's leased program, including dependencies. */
  sourceText(fileName: string): Promise<string | undefined>;
  current(): RegistryView | undefined;
  dispose(): Promise<void>;
}

export interface ServerProjectOptions {
  /** Collect resolution fallback counts. Refresh preserves the committed setting when omitted. */
  readonly collectTiming?: boolean;
  /** Open consumers are required. Other tracked files may belong to a different project. */
  readonly expected?: ReadonlyMap<string, string>;
  /** A synchronous ownership guard checked again immediately before commit. */
  isCurrent?(): boolean;
}

export class ServerSynchronizationError extends Error {
  constructor() {
    super(
      'TypeScript has not synchronized the project sources. Save or restart the TypeScript server.'
    );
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
