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
  current(): RegistryView | undefined;
  dispose(): Promise<void>;
}

export interface ServerConnection {
  defaultProject(
    fileName: string,
    signal?: AbortSignal
  ): Promise<ServerProjectAssociation | undefined>;
  openProject(
    association: ServerProjectAssociation,
    files: readonly string[],
    signal?: AbortSignal
  ): Promise<ServerProject>;
  dispose(): Promise<void>;
}
