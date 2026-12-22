import type {
  ObservedTransition,
  AnalyzerWork,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {StylesheetPartResult} from '../template/css-metadata.js';
import type {CssTemplateDocument} from '../template/css-document.js';
import type {SourceRange} from '../contracts.js';
import type {BuiltinRuleId} from '../template/rules/builtins.js';
import type {RuleLevel} from '../template/rule-engine/policy.js';
import type {RegistryView} from '../registry.js';
import type {TemplateTagOptions} from '../template/language.js';
import type {ServerTemplateSession} from '../template/analysis.js';
import type {
  MarkupCompletion,
  MarkupHover,
} from '../template/markup-features.js';

export type StartupMarkup =
  | {kind: 'completion'; items: readonly MarkupCompletion[]; current(): boolean}
  | {kind: 'hover'; hover: MarkupHover; current(): boolean};

export type StartupMarkupQuery = (
  fileName: string,
  offset: number,
  kind: StartupMarkup['kind'],
  signal: AbortSignal
) => Promise<StartupMarkup | undefined>;

export interface ServerProjectAssociation {
  readonly id: string;
  readonly currentDirectory: string;
  readonly configFileName?: string;
}

/** Immutable file identities for a single committed server program. */
export interface ServerProjectInputs {
  /** Normalized rule data only. Raw plugin settings never enter host logs. */
  readonly ruleProfile?: {
    readonly key: string;
    readonly strict: boolean;
    readonly rules: Readonly<Partial<Record<BuiltinRuleId, RuleLevel>>>;
    readonly warning?: string;
    readonly templateTags?: TemplateTagOptions;
  };
  readonly configResolutionFiles?: readonly string[];
  readonly metadataFiles?: readonly string[];
  readonly resolutionFiles?: readonly string[];
  /** A known list requires local root selection and a completed import
   * index. An absent list cannot exclude a newly created source. */
  readonly lookupDirectories?: readonly string[];
  /** Evidence for the input transition, independent of rule publication. */
  readonly observedTransition?: ObservedTransition;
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
  /** Exact identifier start, or the comment start when mapping a JSDoc block. */
  readonly originalOffset: number;
  readonly documentation?: {
    readonly generated: SourceRange;
    readonly originalEnd: number;
  };
}

/** An independent registry lifetime with one committed scope at a time. */
export interface ServerProject {
  readonly templates: ServerTemplateSession;
  stylesheetParts(
    text: string,
    language: CssTemplateDocument['language'],
    offset: number | undefined,
    signal: AbortSignal
  ): Promise<
    StylesheetPartResult & {severity: 'warning' | 'error' | undefined}
  >;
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
  /** Start only for eligible open consumers and subscribe before serving CEM facts. */
  readonly preloadManifests?: {
    readonly files: ReadonlyMap<string, string>;
    observe(inputs: ServerProjectInputs): boolean;
    ready(query: StartupMarkupQuery): void;
  };
  /** Observed changes that may redirect imports without changing membership. */
  readonly resolutionChanges?: ReadonlySet<string>;
  /** The editor continuously observed all inputs since this verified lease.
   * Any other contributing event must revoke isCurrent before publication. */
  readonly documentEdit?: {
    readonly fileName: string;
    readonly baseSnapshotId: string;
    readonly previousText: string;
    readonly others?: readonly {fileName: string; previousText: string}[];
    /** Revoked on any subsequent input, for lazy enrichment after admission. */
    readonly observation?: AbortSignal;
    /** Let a superseding edit cancel an unstable parse before full reconciliation. */
    beforeSyntaxRecovery?(): Promise<void>;
  };
  /** Collect resolution fallback counts. Refresh preserves the committed setting when omitted. */
  readonly collectTiming?: boolean;
  /** Open consumers are required. Other tracked files may belong to a different project. */
  readonly expected?: ReadonlyMap<string, string>;
  /** Tracked text for supplemental artifacts. Exclude closed-file validation reads. */
  readonly metadataOverlays?: ReadonlyMap<string, string>;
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
  readonly reason: 'source' | 'association';

  constructor(fileName?: string, reason: 'source' | 'association' = 'source') {
    super(
      reason === 'association'
        ? 'Server project association changed.'
        : 'TypeScript has not synchronized the project sources. Save or restart the TypeScript server.'
    );
    this.reason = reason;
    if (fileName) this.fileName = fileName;
  }
}

export interface ServerConnection {
  /** Optional, operation-local diagnostic accounting. */
  withWork?<T>(work: AnalyzerWork, run: () => T): T;
  /** Aborted when the underlying API pipe closes, including during pending reads. */
  readonly disconnected: AbortSignal;
  defaultProject(
    fileName: string,
    signal?: AbortSignal
  ): Promise<ServerProjectAssociation | undefined>;
  openStylesheetProject(
    configFileName: string,
    signal?: AbortSignal,
    options?: ServerProjectOptions
  ): Promise<ServerProject>;
  refreshStylesheetProject(
    project: ServerProject,
    signal?: AbortSignal,
    options?: ServerProjectOptions
  ): Promise<void>;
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
