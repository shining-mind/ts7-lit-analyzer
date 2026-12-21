export {currentSnapshotOnly, forEnrichment} from './session/operations.js';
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
  type AnalyzerWork,
  withAnalyzerWork,
  bindAnalyzerWork,
  countWork,
  readProgramSource,
  checkConsumer,
  decision,
} from './work.js';
