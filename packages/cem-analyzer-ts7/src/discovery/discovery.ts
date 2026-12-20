import {isDeepStrictEqual} from 'node:util';
import {mapInBatches} from '../batches.js';
import type {
  AnalysisIssue,
  ConsumerProvenance,
  DiscoveryResult,
  PackageIdentity,
  WebComponentRecord,
} from '../contracts.js';
import {
  componentMetadata,
  mergeComponentMetadata,
  type MetadataContext,
} from './metadata.js';
import type {BaseDocumentationCache} from './base-documentation-cache.js';
import type {
  ModuleGraph,
  ModuleRecord,
  UnresolvedModule,
} from '../graph/module-graph.js';
import type {ComponentCollector} from '../semantics/collector.js';
import type {SnapshotServices} from '../semantics/index.js';
import {registerRecordSuccessors} from './successors.js';
import {collectFrameworkMetadata} from '../strategies/index.js';

export interface DiscoveryResultOptions {
  filterCandidates?: boolean;
  baseDocumentationCache?: BaseDocumentationCache;
}

export function unresolvedModuleIssue({
  fileName,
  moduleSpecifier,
}: UnresolvedModule): AnalysisIssue {
  return {
    code: 'unresolved-module',
    message: `Cannot resolve '${moduleSpecifier}' from '${fileName}'.`,
    fileName,
    moduleSpecifier,
  };
}

export async function createDiscoveryResult(
  generation: number,
  graph: ModuleGraph,
  overlayFiles: readonly string[],
  {
    collector,
    semantics,
    recovery,
  }: Pick<SnapshotServices, 'collector' | 'semantics'> &
    Pick<MetadataContext, 'recovery'>,
  previous?: {
    result: DiscoveryResult;
    affectedFiles: ReadonlySet<string>;
    moduleFiles: ReadonlySet<string>;
    refreshExports?: boolean;
  },
  options?: DiscoveryResultOptions
): Promise<DiscoveryResult> {
  const {program, checker, project, snapshotId} = semantics;
  const affectedFiles = previous?.affectedFiles ?? new Set<string>();
  const filesToCollect = new Set(affectedFiles);
  const reusableComponents = new Map<string, WebComponentRecord>();
  for (const component of previous?.result.components ?? []) {
    if (isUnaffected(component, affectedFiles)) {
      reusableComponents.set(component.declarationEvidence.id, component);
    } else {
      filesToCollect.add(component.declarationEvidence.fileName);
    }
  }
  const issues = graph.unresolvedModules.map(unresolvedModuleIssue);
  const modulesByFile = new Map(
    graph.modules.map((module) => [module.fileName, module])
  );
  const files = await mapInBatches(graph.modules, 64, (module) =>
    program.getSourceFile(module.fileName)
  );
  const sourceFiles = files.filter((file) => file !== undefined);

  const metadataContext: MetadataContext = {
    program,
    checker,
    sourceFiles,
    ...(recovery ? {recovery} : {}),
    snapshotId,
    ...(options?.baseDocumentationCache
      ? {baseDocumentationCache: options.baseDocumentationCache}
      : {}),
  };
  const fragments = await collectFrameworkMetadata(metadataContext);
  const byId = new Map(
    fragments.map((fragment) => [fragment.declaration.id, fragment])
  );
  const candidates =
    (options?.filterCandidates ?? true) ? new Set(byId.keys()) : undefined;
  for (const fragment of fragments) {
    if (
      fragment.registrations.some((registration) =>
        affectedFiles.has(registration.fileName)
      ) ||
      fragment.evidence.some((evidence) => affectedFiles.has(evidence.fileName))
    ) {
      filesToCollect.add(fragment.declaration.fileName);
    }
  }

  const inputs = graph.modules.filter(
    (module) =>
      previous?.refreshExports ||
      !previous?.moduleFiles.has(module.fileName) ||
      filesToCollect.has(module.fileName)
  );
  const targets = await collector.exportedClasses(
    inputs.map((module) => module.fileName),
    candidates
  );
  const seen = new Set<string>();
  const unique = targets.filter(({declarationEvidence: {id}}) => {
    if (seen.has(id)) return false;
    seen.add(id);
    const retained = previous?.refreshExports && reusableComponents.get(id);
    return (
      !retained || filesToCollect.has(retained.declarationEvidence.fileName)
    );
  });
  const eligible = candidates
    ? await mapInBatches(unique, 32, ({declarationEvidence}) =>
        componentMetadata(
          program,
          declarationEvidence,
          byId.get(declarationEvidence.id)!
        )
      )
    : undefined;
  const collected = await mapInBatches(
    unique.filter((_, i) => !eligible || eligible[i]),
    8,
    (target) => collector.collectClass(target, true)
  );
  const collectedById = new Map(
    collected.map((record) => [record.declarationEvidence.id, record])
  );

  for (const component of collected) {
    const declarationModule = modulesByFile.get(
      component.declarationEvidence.fileName
    );
    const identity = declarationModule && getPackageIdentity(declarationModule);
    if (identity) component.declarationEvidence.package = identity;
  }

  const exported = new Map<string, WebComponentRecord>();
  for (const {fileName, declarationEvidence} of targets) {
    const id = declarationEvidence.id;
    let component = collectedById.get(id);
    if (!component && previous?.refreshExports) {
      const prior = reusableComponents.get(id);
      if (!prior) continue;
      component = exported.get(id);
      if (!component) {
        component = {
          ...prior,
          declarationEvidence: {
            ...prior.declarationEvidence,
            exportName:
              declarationEvidence.exportName ?? prior.declaration.name,
          },
        };
        delete component.consumerProvenance;
        exported.set(id, component);
      }
    }
    if (!component) continue;
    addConsumerProvenance(
      component,
      consumerProvenanceEntry(
        modulesByFile.get(fileName)!,
        declarationEvidence.exportName ?? component.declaration.name
      )
    );
  }

  const components = await mergeComponentMetadata(
    collected,
    metadataContext,
    fragments
  );
  for (const component of components) {
    applySuperclassProvenance(component, graph.modules);
  }
  const mergedIds = new Set(
    components.map((component) => component.declarationEvidence.id)
  );
  const moduleFiles = new Set(graph.modules.map((module) => module.fileName));
  for (const [id, component] of reusableComponents) {
    if (
      !mergedIds.has(id) &&
      moduleFiles.has(component.declarationEvidence.fileName)
    ) {
      const copy = exported.get(id);
      if (previous?.refreshExports && !copy) continue;
      const updated =
        copy &&
        (!isDeepStrictEqual(
          copy.consumerProvenance,
          component.consumerProvenance
        ) ||
          copy.declarationEvidence.exportName !==
            component.declarationEvidence.exportName)
          ? copy
          : component;
      registerRecordSuccessors(updated, collector, semantics.handles);
      components.push(updated);
    }
  }
  recovery?.validate();
  return {
    ...(recovery?.artifacts.observations.size
      ? {metadataFiles: recovery.artifacts.files()}
      : {}),
    project,
    snapshotId,
    generation,
    components,
    issues,
    containsOverlays: overlayFiles.length > 0,
    overlayFiles: [...overlayFiles].sort(),
    ...(graph.moduleResolutionFallbackCount !== undefined
      ? {moduleResolutionFallbackCount: graph.moduleResolutionFallbackCount}
      : {}),
  };
}

export function isUnaffected(
  component: WebComponentRecord,
  affectedFiles: ReadonlySet<string>,
  registrationChanges: ReadonlySet<string> = affectedFiles
): boolean {
  return (
    !affectedFiles.has(component.declarationEvidence.fileName) &&
    !component.analysis.issues.some(
      (issue) =>
        issue.fileName !== undefined && affectedFiles.has(issue.fileName)
    ) &&
    !component.documentationEvidence?.some((entry) =>
      affectedFiles.has(entry.fileName)
    ) &&
    !component.eventDispatches?.some((entry) =>
      affectedFiles.has(entry.fileName)
    ) &&
    !component.memberConfigurations?.some((entry) =>
      affectedFiles.has(entry.fileName)
    ) &&
    component.members.every(
      (member) => !affectedFiles.has(member.declaration.fileName)
    ) &&
    component.registrations.every(
      (registration) => !registrationChanges.has(registration.fileName)
    )
  );
}

export function getPackageIdentity(
  module: ModuleRecord
): PackageIdentity | undefined {
  if (!module.packageName) return undefined;
  const marker = 'node_modules/';
  const markerIndex = module.fileName.lastIndexOf(marker);
  if (markerIndex < 0) return undefined;
  return {
    name: module.packageName,
    ...(module.packageVersion ? {version: module.packageVersion} : {}),
    realPath: module.fileName.slice(
      0,
      markerIndex + marker.length + module.packageName.length
    ),
  };
}

/**
 * Attaches the canonical dependency package name to a superclass reference
 * whose declaration module is part of the resolved graph. Heritage bases may be
 * present in the program without being graph modules, so the canonical real
 * path supplies the package name as a fallback. Local and built-in bases keep
 * module-only or name-only references respectively.
 */
export function applySuperclassProvenance(
  component: WebComponentRecord,
  modules: readonly ModuleRecord[]
): void {
  const superclass = component.declaration.superclass;
  if (!superclass?.module) return;
  const module = modules.find(
    (candidate) => candidate.fileName === superclass.module
  );
  const identity = module ? getPackageIdentity(module) : undefined;
  const packageName =
    identity?.name ?? packageNameFromFileName(superclass.module);
  if (packageName) superclass.package = packageName;
}

function packageNameFromFileName(fileName: string): string | undefined {
  const marker = 'node_modules/';
  const markerIndex = fileName.lastIndexOf(marker);
  if (markerIndex < 0) return undefined;
  const segments = fileName.slice(markerIndex + marker.length).split('/');
  if (segments[0]?.startsWith('@')) {
    return segments.length >= 2 ? `${segments[0]}/${segments[1]}` : undefined;
  }
  return segments[0] || undefined;
}

export function consumerProvenanceEntry(
  module: ModuleRecord,
  exportName: string
): ConsumerProvenance {
  const identity =
    getPackageIdentity(module) ?? packageIdentityFromPath(module.fileName);
  return {
    exportName,
    module: module.fileName,
    ...(identity ? {package: identity} : {}),
  };
}

export function packageIdentityFromPath(
  fileName: string
): PackageIdentity | undefined {
  const name = packageNameFromFileName(fileName);
  if (!name) return undefined;
  const marker = 'node_modules/';
  const markerIndex = fileName.lastIndexOf(marker);
  return {
    name,
    realPath: fileName.slice(0, markerIndex + marker.length + name.length),
  };
}

export function addConsumerProvenance(
  component: WebComponentRecord,
  provenance: ConsumerProvenance
): void {
  const list = (component.consumerProvenance ??= []);
  const identity = JSON.stringify(provenance);
  if (!list.some((entry) => JSON.stringify(entry) === identity)) {
    list.push(provenance);
  }
}

/**
 * Resolve all requested aliases in one scan. Member semantics were already
 * collected for each declaration and are independent of its export names.
 */
export async function collectConsumerProvenance(
  components: readonly WebComponentRecord[],
  modules: readonly ModuleRecord[],
  collector: ComponentCollector
): Promise<void> {
  if (!components.length) return;
  const byId = new Map(
    components.map((record) => [record.declarationEvidence.id, record])
  );
  const byFile = new Map(modules.map((module) => [module.fileName, module]));
  const targets = await collector.exportedClasses(
    [...byFile.keys()],
    new Set(byId.keys())
  );

  for (const {fileName, declarationEvidence} of targets) {
    const component = byId.get(declarationEvidence.id)!;
    addConsumerProvenance(
      component,
      consumerProvenanceEntry(
        byFile.get(fileName)!,
        declarationEvidence.exportName ?? component.declaration.name
      )
    );
  }
}
