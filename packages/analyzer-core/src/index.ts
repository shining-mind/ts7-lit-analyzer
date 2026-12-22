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
  BindingEvidence,
  MetadataOptions,
  ComponentAnalysis,
  ConsumerDiscoveryOptions,
  ConsumerProvenance,
  DeclarationEvidence,
  DiscoveryOperationOptions,
  DiscoveryOptions,
  DiscoveryResult,
  DiscoveryScopeOptions,
  DiscoverySession,
  DiscoveryTimingInfo,
  DocumentationEvidence,
  EventDispatchEvidence,
  LazyDiscoverySession,
  MemberConfiguration,
  MemberOptionEvidence,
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
export type {HtmlAttribute, HtmlScope} from './template/semantics/html-data.js';
export type {BuiltinRuleId} from './template/rules/builtins.js';
export type {RuleLevel} from './template/rule-engine/policy.js';
export type {CssTemplateDocument} from './template/css-document.js';
export type {
  EditableDocument,
  EditProjection,
  TemplateEdit,
} from './template/edit-projection.js';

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
export {
  createExpressionMarkers,
  parseLitTemplate,
  type LitBindingKind,
  type LitBindingRecord,
  type LitBindingShape,
  type LitDocumentOptions,
  type LitElementRecord,
  type LitTemplateDocument,
} from './template/lit-document.js';
export {
  buildVirtualTemplate,
  mapSourcePosition,
  mapVirtualPosition,
  type SourceMapping,
  type SourceMappingKind,
  type SourcePositionMapping,
  type VirtualPositionMapping,
  type VirtualTemplate,
} from './template/source-map.js';

export type {
  BooleanBindingCompatibility,
  EventListenerCompatibility,
} from './template/compatibility.js';

export type {
  MarkupDefinition,
  MarkupDefinitionTarget,
} from './template/markup-definition.js';
export {
  isMarkupCompletionName,
  type MarkupCompletion,
  type MarkupHover,
} from './template/markup-features.js';

export type {
  CssColor,
  CssColorInformation,
  CssColorPresentation,
} from './template/css-service.js';
export {
  stylesheetHasPartReceivers,
  stylesheetVariable,
} from './template/css-selectors.js';
export type {StylesheetPartResult} from './template/css-metadata.js';
export {stylesheetVariables} from './template/css-metadata.js';
