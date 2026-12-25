import type {CustomElementDeclaration} from 'custom-elements-manifest';
import type {TimingInfo} from 'typescript/async';

import type {
  SourceRange,
  ProjectIdentity,
  SemanticReference,
} from './semantics/contracts.js';

export type {
  SourceRange,
  ProjectIdentity,
  SemanticReference,
} from './semantics/contracts.js';

export type DiscoveryTimingInfo = TimingInfo;

export interface DocumentationEvidence {
  kind: 'jsdoc' | 'inline-event';
  tagName: string;
  fileName: string;
  range: SourceRange;
  memberName?: string;
  /** Exact enclosing block for named targets in emitted declarations. */
  commentRange?: SourceRange;
  /** Explicit API name in this JSDoc tag, independent of any TS member. */
  name?: string;
  identifierRange?: SourceRange;
  /** An explicitly documented event type, never semantic evidence. */
  documentedEventType?: string;
  /** Zero for the component itself, one for its nearest base. */
  inheritanceDepth?: number;
}

export interface PackageIdentity {
  name: string;
  version?: string;
  realPath: string;
}

export interface DeclarationEvidence {
  id: string;
  fileName: string;
  range: SourceRange;
  /** Original UTF-16 span of a declared identifier within the full declaration. */
  identifierRange?: SourceRange;
  exportName?: string;
  package?: PackageIdentity;
}

export interface RegistrationEvidence {
  tagName: string;
  fileName: string;
  range: SourceRange;
  scope: 'global' | 'custom';
  registryDeclarationId?: string;
  strategy: string;
}

export type FrameworkName = 'vanilla' | 'lit';

/** Source syntax only. A reference does not establish runtime identity. */
export interface MemberOptionEvidence {
  name: string;
  range: SourceRange;
  value:
    | {kind: 'reference'; name: string}
    | {kind: 'literal'; value: string | boolean}
    | {kind: 'function'}
    | {kind: 'object'; keys: string[]; incomplete: boolean}
    | {kind: 'unresolved'};
}

export interface MemberConfiguration {
  /** Canonical class that wrote this configuration in the consumer program. */
  owner?: string;
  /** Supplementary syntax with no checker symbol in the consumer program. */
  supplemental?: true;
  memberName: string;
  strategy: FrameworkName;
  origin: 'decorator' | 'compiled-decorator' | 'static';
  fileName: string;
  range: SourceRange;
  attribute:
    | {kind: 'default' | 'explicit'; name: string}
    | {kind: 'disabled'}
    | {kind: 'unresolved'; range: SourceRange};
  options: MemberOptionEvidence[];
}

export const AnalysisCapability = {
  registration: 1 << 0,
  semantics: 1 << 1,
  attributes: 1 << 2,
  events: 1 << 3,
  slots: 1 << 4,
  css: 1 << 5,
  all: (1 << 6) - 1,
} as const;

export type AnalysisCapability =
  (typeof AnalysisCapability)[keyof typeof AnalysisCapability];

export interface AnalysisIssue {
  code: string;
  message: string;
  fileName?: string;
  moduleSpecifier?: string;
  range?: SourceRange;
}

export interface ComponentAnalysis {
  complete: number;
  incomplete: number;
  issues: AnalysisIssue[];
}

export function markAnalysisComplete(
  analysis: ComponentAnalysis,
  capabilities: number
): void {
  analysis.complete |= capabilities;
  analysis.incomplete &= ~capabilities;
}

export function markAnalysisIncomplete(
  analysis: ComponentAnalysis,
  capabilities: number
): void {
  analysis.complete &= ~capabilities;
  analysis.incomplete |= capabilities;
}

/** The new expression passed to this.dispatchEvent. Resolve its type on the current snapshot. */
export interface EventDispatchEvidence {
  name: string;
  identifierRange?: SourceRange;
  inheritanceDepth?: number;
  fileName: string;
  range: SourceRange;
}

export interface MemberSemantics {
  memberName: string;
  declaration: DeclarationEvidence;
  type?: SemanticReference;
  writeType?: SemanticReference;
  signature?: SemanticReference;
}

/**
 * A consumer-facing path that reaches a declaration: the exported alias and the
 * module/package the consumer imports from. Canonical declaration identity stays
 * authoritative; re-exports contribute additional provenance entries.
 */
export interface ConsumerProvenance {
  exportName: string;
  module: string;
  package?: PackageIdentity;
}

export interface BindingEvidence {
  source: 'manifest' | 'implementation';
  fileName: string;
  owner: string;
  memberName?: string;
  name?: string;
  status: 'confirmed' | 'disabled' | 'unverified';
}

export interface MetadataOptions {
  /** Package name to package-relative manifest. */
  manifests?: Readonly<Record<string, string>>;
  allowRead?: (canonicalPath: string) => boolean;
  observe?: (event: 'reads' | 'parses', bytes?: number) => void;
}

export interface WebComponentRecord {
  bindingEvidence?: BindingEvidence[];
  /** Verified class identities usable when attaching manifest documentation. */
  manifestClassEvidence?: readonly {
    readonly declarationId: string;
    readonly declarationFile: string;
    readonly module: string;
    readonly className: string;
    readonly packageRoot?: string;
  }[];
  /** The collected TypeScript class declares its own type parameters. */
  hasTypeParameters?: true;
  /** Present only when the collector can rule out missing public instance fields. */
  publicFields?: readonly string[];
  declaration: CustomElementDeclaration;
  declarationEvidence: DeclarationEvidence;
  project: ProjectIdentity;
  registrations: RegistrationEvidence[];
  members: MemberSemantics[];
  analysis: ComponentAnalysis;
  documentationEvidence?: DocumentationEvidence[];
  eventDispatches?: EventDispatchEvidence[];
  memberConfigurations?: MemberConfiguration[];
  consumerProvenance?: ConsumerProvenance[];
}

export interface DiscoveryResult {
  /** Supplied programs include all scoped modules checked for unresolved imports. */
  observedImporters?: readonly string[];
  metadataFiles?: readonly string[];
  /** Files that can redirect a resolution without changing the source set. */
  resolutionFiles?: readonly string[];
  /** Additional source search locations for a supplied program, including
   * relative imports with no resolved file in this snapshot. */
  lookupDirectories?: readonly string[];
  project: ProjectIdentity;
  snapshotId: string;
  generation: number;
  components: WebComponentRecord[];
  issues: AnalysisIssue[];
  containsOverlays: boolean;
  overlayFiles: string[];
  /** Present only when diagnostic timing collection is enabled. */
  moduleResolutionFallbackCount?: number;
}

export interface MemberTypeQuery {
  text: string;
  reference: SemanticReference;
}

export interface VirtualSourceFile {
  fileName: string;
  text: string;
}

export interface SourceOverlay extends VirtualSourceFile {
  version?: number;
}

export interface TaggedTemplateTag {
  range: SourceRange;
  text: string;
  declaration?: DeclarationEvidence;
  unresolvedAlias?: boolean;
}

export interface TaggedTemplateSegment {
  rawRange: SourceRange;
  rawText: string;
  cookedText?: string;
}

export interface TaggedTemplateExpression {
  range: SourceRange;
  interpolationRange: SourceRange;
}

export interface TaggedTemplateRecord {
  projectId: string;
  snapshotId: string;
  fileName: string;
  range: SourceRange;
  tag: TaggedTemplateTag;
  staticSegments: TaggedTemplateSegment[];
  expressions: TaggedTemplateExpression[];
}

export interface DiscoveryOperationOptions {
  signal?: AbortSignal;
}

export interface DiscoveryScopeOptions extends DiscoveryOperationOptions {
  /** Require project-owned inputs even for explicitly configured package roots. */
  projectSourcesOnly?: boolean;
}

export interface VirtualSymlink {
  target: string;
}

interface DiscoveryOptionsBase {
  metadata?: MetadataOptions;
  currentDirectory?: string;
  files?: readonly VirtualSourceFile[];
  overlays?: readonly SourceOverlay[];
  symlinks?: Readonly<Record<string, VirtualSymlink>>;
  eagerness?: 'eager' | 'lazy';
  retentionBound?: number;
  collectTiming?: boolean;
}

export interface StandaloneDiscoveryOptions extends DiscoveryOptionsBase {
  mode: 'standalone';
  rootFiles: readonly string[];
  compilerOptions?: Readonly<Record<string, unknown>>;
}

export interface ConsumerDiscoveryOptions extends DiscoveryOptionsBase {
  mode: 'consumer';
  configFileName: string;
}

export type DiscoveryOptions =
  StandaloneDiscoveryOptions | ConsumerDiscoveryOptions;
