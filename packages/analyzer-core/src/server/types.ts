import type {RegistryView} from '../registry.js';
import type {TemplateAnalysisSession} from '../template/analysis.js';

export interface ServerProjectAssociation {
  readonly id: string;
  readonly currentDirectory: string;
  readonly configFileName?: string;
}

/** One fully prepared scope. A changed program or scope needs a new session. */
export interface ServerProject {
  readonly templates: TemplateAnalysisSession;
  /** Read canonical text from this project's leased program, including dependencies. */
  sourceText(fileName: string): Promise<string | undefined>;
  current(): RegistryView | undefined;
  dispose(): Promise<void>;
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
    options?: {collectTiming: boolean}
  ): Promise<ServerProject>;
  /** A disconnected pipe cannot complete pending reads. Close its client before draining. */
  dispose(options?: {disconnected: boolean}): Promise<void>;
}
