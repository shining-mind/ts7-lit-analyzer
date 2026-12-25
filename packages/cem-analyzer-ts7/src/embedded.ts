export {currentSnapshotOnly, forEnrichment} from './session/operations.js';
export {ManifestReadBudget} from './recovery/artifacts.js';
export {
  collectManifestDocumentation,
  type ManifestClassDocumentation,
  type DocumentedName,
} from './recovery/manifest-documentation.js';
export {extractTaggedTemplates} from './templates/index.js';
export {forgetTaggedTemplateExtraction} from './templates/tagged-templates.js';
export {createEmbeddedDiscovery} from './session/session.js';
export {
  ProjectContext,
  suppliedSourceNames,
  type SnapshotAccess,
  type SuppliedProgram,
  type ObservedTransition,
} from './session/project-context.js';
export {sourceCalls} from './strategies/abstract.js';
export {mayConfigureMembers} from './strategies/index.js';
export {documentedIdentifier} from './discovery/jsdoc.js';
export {selectDeclaration} from './semantics/declaration.js';
export {
  hasExposedErrorType,
  isResolvedSetterType,
  isResolvedWriteType,
} from './semantics/write-type.js';
export {
  type AnalyzerWork,
  withAnalyzerWork,
  bindAnalyzerWork,
  countWork,
  readProgramSource,
  checkConsumer,
  decision,
} from './work.js';
