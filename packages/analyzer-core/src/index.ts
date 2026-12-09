export const analyzerPackageVersion = '0.0.0';

export type {
  AnalyzerCodeFix,
  AnalyzerCodeFixAction,
  AnalyzerConfig,
  AnalyzerDiagnostic,
  SourceRange,
} from './contracts.js';

export {AnalysisCapability} from '@ts7-lit-analyzer/cem-analyzer-ts7';
export type {
  AnalysisIssue,
  BooleanBindingCompatibility,
  ComponentAnalysis,
  ConsumerDiscoveryOptions,
  ConsumerProvenance,
  DeclarationEvidence,
  DiscoveryOperationOptions,
  DiscoveryOptions,
  DiscoveryResult,
  DiscoverySession,
  DiscoveryTimingInfo,
  EventListenerCompatibility,
  DocumentationEvidence,
  LazyDiscoverySession,
  MemberSemantics,
  MemberTypeQuery,
  PackageIdentity,
  ProjectIdentity,
  RegistrationEvidence,
  SemanticReference,
  SourceOverlay,
  StandaloneDiscoveryOptions,
  TaggedTemplateExpression,
  TaggedTemplateRecord,
  TaggedTemplateSegment,
  TaggedTemplateTag,
  VirtualSourceFile,
  VirtualSymlink,
  WebComponentRecord,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';

export {
  capabilityStatus,
  createRegistryView,
  findEvent,
  findMember,
  findProperty,
  findSlot,
  memberDeclaration,
  optionalMetadataCoverage,
  resolveAttribute,
  superclassReference,
  type AttributeResolution,
  type CapabilityStatus,
  type MetadataCoverage,
  type RegistryView,
} from './registry.js';

export {RegistrySemantics, type SemanticProvider} from './semantics.js';

export {
  createRegistrySession,
  type LazyRegistrySession,
  type RegistrySession,
} from './session.js';

export {
  createTemplateAnalysisSession,
  type PropertyCompletionItem,
  type PropertyDefinition,
  type PropertyHover,
  type TemplateAnalysisOptions,
  type TemplateAnalysisResult,
  type TemplateAnalysisSession,
} from './template/analysis.js';
export type {
  LitBindingKind,
  LitBindingRecord,
  LitBindingShape,
  LitDocumentOptions,
  LitElementRecord,
  LitTemplateDocument,
} from './template/lit-document.js';
export type {
  SourceMapping,
  SourceMappingKind,
  SourcePositionMapping,
  VirtualPositionMapping,
  VirtualTemplate,
} from './template/source-map.js';
