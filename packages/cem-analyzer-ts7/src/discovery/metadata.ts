import {readProgramSource} from '../work.js';
import {bind} from '../recovery/bindings.js';
import type {
  Attribute,
  ClassMember,
  CustomElementField,
} from 'custom-elements-manifest';
import type {Checker, Program} from 'typescript/async';
import {
  isClassDeclaration,
  isExpressionStatement,
  SyntaxKind,
  type ClassDeclaration,
  type Node,
  type SourceFile,
} from 'typescript/ast';

import {mapInBatches} from '../batches.js';
import {
  AnalysisCapability,
  markAnalysisComplete,
  markAnalysisIncomplete,
} from '../contracts.js';
import type {DeclarationEvidence, WebComponentRecord} from '../contracts.js';
import {
  collectClassDocumentation,
  collectMemberDocumentation,
  type ClassDocumentationFragment,
} from './jsdoc.js';
import type {ModuleGraph} from '../graph/module-graph.js';
import {
  collectFrameworkMetadata,
  type ComponentFrameworkFragment,
} from '../strategies/index.js';
import {
  type ConfigurationWrite,
  type ClassLikeDeclaration,
} from '../strategies/abstract.js';
import {
  resolveBaseClass,
  type BaseDocumentation,
  type BaseDocumentationCache,
} from './base-documentation-cache.js';
import {resolveConfigurations} from '../strategies/member-configuration.js';

export interface MetadataContext {
  screening?: {files: ReadonlySet<string>; all: readonly string[]};
  recovery?: import('../recovery/recovery.js').Recovery;
  program: Program;
  checker: Checker;
  sourceFiles: readonly SourceFile[];
  snapshotId?: string;
  baseDocumentationCache?: BaseDocumentationCache;
}

export async function createMetadataContext(
  program: Program,
  rootFiles: readonly string[],
  graph: ModuleGraph,
  options?: {
    recovery?: import('../recovery/recovery.js').Recovery;
    snapshotId?: string;
    baseDocumentationCache?: BaseDocumentationCache;
  }
): Promise<MetadataContext> {
  const fileNames = new Set([
    ...rootFiles,
    ...graph.modules.map((module) => module.fileName),
  ]);
  const all = [...fileNames];
  const screenedFiles = new Set<string>();
  for (const name of graph.leaves ?? [])
    if (fileNames.delete(name)) screenedFiles.add(name);
  const files = await mapInBatches([...fileNames], 64, (name) =>
    readProgramSource(program, name)
  );
  const sourceFiles = files.filter((file) => file !== undefined);

  return {
    program,
    checker: program.getProject().checker,
    sourceFiles,
    ...(screenedFiles.size ? {screening: {files: screenedFiles, all}} : {}),
    ...options,
  };
}

// Apply the same publication gate before eager member collection and
// during merge. Unregistered bases still contribute inherited metadata.
export async function componentMetadata(
  program: Program,
  evidence: DeclarationEvidence,
  fragment: ComponentFrameworkFragment
) {
  const classDeclaration = await findClassDeclaration(program, evidence);
  const documentation = classDeclaration
    ? collectClassDocumentation(classDeclaration)
    : undefined;
  if (
    documentation?.ignored ||
    (!fragment.registrations.length && !documentation?.tagName)
  )
    return undefined;
  return {classDeclaration, documentation};
}

import {FragmentIndex} from '../registry/fragments.js';

export async function mergeComponentMetadata(
  components: readonly WebComponentRecord[],
  context: MetadataContext,
  collectedFragments?: readonly ComponentFrameworkFragment[] | FragmentIndex
): Promise<WebComponentRecord[]> {
  const fragments =
    collectedFragments ?? (await collectFrameworkMetadata(context));
  const fragmentsByDeclaration =
    fragments instanceof FragmentIndex
      ? fragments
      : new FragmentIndex(fragments);
  const result = await mapInBatches(components, 32, async (component) => {
    const fragment = fragmentsByDeclaration.get(
      component.declarationEvidence.id
    );
    if (!fragment) return undefined;
    const candidate = await componentMetadata(
      context.program,
      component.declarationEvidence,
      fragment
    );
    if (!candidate) return undefined;
    const {classDeclaration, documentation} = candidate;
    const baseDocumentation = classDeclaration
      ? await collectBaseDocumentation(
          classDeclaration,
          component.declarationEvidence.id,
          context
        )
      : [];
    return mergeComponent(
      component,
      fragment,
      documentation,
      baseDocumentation,
      context,
      fragmentsByDeclaration
    );
  });

  return result.filter((record) => record !== undefined);
}

async function mergeComponent(
  component: WebComponentRecord,
  fragment: ComponentFrameworkFragment,
  documentation: ClassDocumentationFragment | undefined,
  baseDocumentation: readonly BaseDocumentation[],
  context: MetadataContext,
  fragmentsByDeclaration: FragmentIndex
): Promise<WebComponentRecord> {
  const declaration = component.declaration;
  const framework = memberMetadata(
    component,
    fragment,
    baseDocumentation,
    fragmentsByDeclaration
  );
  const metadataMembers = new Map(
    framework.members.map((member) => [member.name, member])
  );

  for (const member of documentation?.members ?? []) {
    metadataMembers.set(
      member.name,
      mergeFieldMetadata(metadataMembers.get(member.name), member)
    );
  }

  const ignoredMembers = new Set<string>();
  const documentedMembers = new Map<string, CustomElementField>();
  const memberAttributes: Attribute[] = [];
  const memberEvidence: ClassDocumentationFragment['evidence'] = [];
  const evidence = await memberNodes(context.program, component.members);
  for (const semantics of component.members) {
    const node = evidence.get(semantics.declaration);
    const documentationHost =
      node?.parent && isExpressionStatement(node.parent) ? node.parent : node;
    if (!documentationHost) continue;
    const memberDocumentation = collectMemberDocumentation(documentationHost);
    const memberName = memberDocumentation.memberName ?? semantics.memberName;
    if (memberDocumentation.ignored) {
      ignoredMembers.add(memberName);
      continue;
    }
    if (memberDocumentation.member) {
      documentedMembers.set(memberName, memberDocumentation.member);
    }
    memberAttributes.push(...memberDocumentation.attributes);
    memberEvidence.push(
      ...memberDocumentation.evidence.filter(
        (entry) =>
          entry.tagName === 'attr' ||
          entry.tagName === 'attribute' ||
          entry.tagName === 'prop' ||
          entry.tagName === 'property'
      )
    );
  }

  declaration.members = (declaration.members ?? [])
    .filter((member) => !ignoredMembers.has(member.name))
    .map((member) => {
      const metadata = metadataMembers.get(member.name);
      const documented = documentedMembers.get(member.name);
      return mergeFieldMetadata(
        mergeFieldMetadata(metadata, documented),
        member
      );
    });
  for (const [name, member] of metadataMembers) {
    if (
      !ignoredMembers.has(name) &&
      !declaration.members.some((candidate) => candidate.name === name)
    ) {
      declaration.members.push(member);
    }
  }
  component.members = component.members.filter(
    (member) => !ignoredMembers.has(member.memberName)
  );

  const publicConfigurations = framework.configurations.filter(
    (entry) => !ignoredMembers.has(entry.memberName)
  );
  if (publicConfigurations.length)
    component.memberConfigurations = publicConfigurations;

  declaration.attributes = mergeUnique(
    framework.attributes.filter(
      (attribute) =>
        !attribute.fieldName || !ignoredMembers.has(attribute.fieldName)
    ),
    documentation?.attributes ?? [],
    memberAttributes
  );
  declaration.events = mergeNamed(
    mergeUnique(fragment.events, documentation?.events ?? []),
    ...baseDocumentation.map((base) => base.events)
  );
  const dispatches = [
    ...(documentation?.eventDispatches ?? []),
    ...baseDocumentation.flatMap((base, index) =>
      base.eventDispatches.map((entry) => ({
        ...entry,
        inheritanceDepth: index + 1,
      }))
    ),
  ];
  if (dispatches.length) {
    component.eventDispatches = dispatches;
  }

  declaration.slots = mergeNamed(
    mergeUnique(documentation?.slots ?? []),
    ...baseDocumentation.map((base) => base.slots)
  );
  declaration.cssParts = mergeNamed(
    mergeUnique(documentation?.cssParts ?? []),
    ...baseDocumentation.map((base) => base.cssParts)
  );
  declaration.cssProperties = mergeNamed(
    mergeUnique(documentation?.cssProperties ?? []),
    ...baseDocumentation.map((base) => base.cssProperties)
  );
  declaration.cssStates = mergeNamed(
    mergeUnique(documentation?.cssStates ?? []),
    ...baseDocumentation.map((base) => base.cssStates)
  );
  if (documentation?.description && !declaration.description) {
    declaration.description = documentation.description;
  }
  const summary =
    documentation?.summary ??
    baseDocumentation.find((base) => base.summary)?.summary;
  if (summary) declaration.summary = summary;
  const documentationEvidence = [
    ...(documentation?.evidence ?? []),
    ...memberEvidence,
    ...baseDocumentation.flatMap((base, index) =>
      base.evidence.map((entry) => ({...entry, inheritanceDepth: index + 1}))
    ),
  ];
  if (documentationEvidence.length > 0) {
    component.documentationEvidence = documentationEvidence;
  }
  const tagName = documentation?.tagName ?? fragment.registrations[0]?.tagName;
  if (tagName) {
    declaration.customElement = true;
    declaration.tagName = tagName;
  }
  component.registrations = [...fragment.registrations];
  markAnalysisComplete(
    component.analysis,
    AnalysisCapability.registration |
      AnalysisCapability.attributes |
      AnalysisCapability.events |
      AnalysisCapability.slots |
      AnalysisCapability.css
  );
  if (framework.issues.length > 0) {
    markAnalysisIncomplete(component.analysis, AnalysisCapability.attributes);
    component.analysis.issues.push(...framework.issues);
  }
  if (context.recovery)
    bind(
      component,
      context.recovery,
      baseDocumentation.map((b) => b.declarationId),
      framework.uncertainMap
    );
  const classEvidence = [
    component.declarationEvidence.id,
    ...baseDocumentation.map(({declarationId}) => declarationId),
  ].flatMap((declarationId) => {
    const separator = declarationId.lastIndexOf('#');
    const declarationFile = declarationId.slice(0, separator);
    const installed = context.recovery?.owners.get(declarationId);
    if (installed?.runtimeClass && !installed.ambiguous) {
      return [
        {
          declarationId,
          declarationFile,
          module: installed.path,
          className: installed.runtimeClass,
          packageRoot: installed.root,
        },
      ];
    }
    // An exact program module can also describe its own class directly.
    // No path substitution is possible without a verified installed route.
    return declarationId === component.declarationEvidence.id
      ? []
      : [
          {
            declarationId,
            declarationFile,
            module: declarationFile,
            className: declarationId.slice(separator + 1),
          },
        ];
  });
  if (classEvidence.length) component.manifestClassEvidence = classEvidence;
  return component;
}

function memberMetadata(
  component: WebComponentRecord,
  fragment: ComponentFrameworkFragment,
  bases: readonly BaseDocumentation[],
  fragments: FragmentIndex
) {
  const hierarchy = new Set([
    fragment.declaration.id,
    ...bases.map((base) => base.declarationId),
  ]);
  const layers = bases.toReversed().flatMap(({declarationId}) => {
    const writes = fragments.get(declarationId)?.configurationWrites;
    return writes ? [writes] : [];
  });
  const inheritedAttributes: Attribute[] = [];
  const inheritedMembers: CustomElementField[] = [];
  const declared = new Set<string>();
  const mixins: ConfigurationWrite[] = [];
  for (const {memberName, declaration} of component.members) {
    declared.add(memberName);
    const owner = findDeclaringFragment(fragments, declaration, memberName);
    if (!owner || owner === fragment) continue;
    const inherited = owner.independent ?? owner;
    inheritedAttributes.push(
      ...inherited.attributes.filter(
        (attribute) => attribute.fieldName === memberName
      )
    );
    const member = inherited.members.find((item) => item.name === memberName);
    if (member) inheritedMembers.push(member);

    // An intersection from a mixin may only expose the declaring member.
    if (!hierarchy.has(owner.declaration.id)) {
      const configuration = owner.memberConfigurations?.find(
        (entry) => entry.memberName === memberName
      );
      if (configuration) mixins.push({kind: 'member', configuration});
    }
  }

  if (mixins.length) layers.unshift(mixins);
  const declarationOnly = /\.d\.[cm]?ts$/.test(
    component.declarationEvidence.fileName
  );
  if (!layers.length && !declarationOnly && !fragment.issues.length) {
    return {
      members: [...fragment.members, ...inheritedMembers],
      attributes: [...fragment.attributes, ...inheritedAttributes],
      issues: fragment.issues,
      configurations: fragment.memberConfigurations ?? [],
      uncertainMap: undefined,
    };
  }

  if (fragment.configurationWrites) layers.push(fragment.configurationWrites);
  const resolved = resolveConfigurations(layers, component.declaration.members);
  const independent = fragment.independent ?? fragment;
  const attributes = [...independent.attributes, ...inheritedAttributes];
  const members = [...independent.members, ...inheritedMembers];
  const direct = new Set(fragment.members.map((member) => member.name));
  const visible = (name: string) =>
    declared.has(name) || (!declarationOnly && direct.has(name));
  members.push(...resolved.members.filter((member) => visible(member.name)));

  // Preserve direct declaration order, then checker order for inherited members.
  const byField = new Map(
    resolved.attributes.map((attribute) => [attribute.fieldName, attribute])
  );
  for (const name of new Set([...direct, ...declared])) {
    const attribute = byField.get(name);
    if (attribute && visible(name)) attributes.push(attribute);
  }

  return {
    members,
    attributes,
    issues: [...independent.issues, ...resolved.issues],
    uncertainMap: resolved.uncertainMap,
    configurations: resolved.configurations.filter((entry) =>
      visible(entry.memberName)
    ),
  };
}

function findDeclaringFragment(
  fragments: FragmentIndex,
  evidence: DeclarationEvidence,
  memberName: string
): ComponentFrameworkFragment | undefined {
  const declarationId = evidence.id.replace(/\.[^.]+$/, '');
  const direct = fragments.get(declarationId);
  if (
    direct?.members.some((member) => member.name === memberName) ||
    direct?.attributes.some((attribute) => attribute.fieldName === memberName)
  ) {
    return direct;
  }
  for (const fragment of fragments.forFile(evidence.fileName)) {
    if (
      fragment.declaration.fileName === evidence.fileName &&
      fragment.declaration.range.start <= evidence.range.start &&
      fragment.declaration.range.end >= evidence.range.end &&
      fragment.members.some((member) => member.name === memberName)
    )
      return fragment;
  }
  return undefined;
}

function mergeFieldMetadata<T extends ClassMember>(
  metadata: CustomElementField | undefined,
  member: T
): T;
function mergeFieldMetadata(
  metadata: CustomElementField | undefined,
  member: CustomElementField | undefined
): CustomElementField | undefined;
function mergeFieldMetadata(
  metadata: CustomElementField | undefined,
  member: ClassMember | undefined
): ClassMember | undefined {
  if (!metadata) return member;
  if (!member) return metadata;
  const merged = {...metadata, ...member};
  if (member.kind === 'field' && !member.type && metadata.type) {
    (merged as CustomElementField).type = metadata.type;
  }
  return merged;
}

function mergeUnique<T>(...groups: readonly (readonly T[])[]): T[] {
  const result: T[] = [];
  const identities = new Set<string>();
  for (const group of groups) {
    for (const item of group) {
      const identity = JSON.stringify(item);
      if (!identities.has(identity)) {
        identities.add(identity);
        result.push(item);
      }
    }
  }
  return result;
}

/**
 * Deduplicates named metadata by name with first-group precedence, so subclass
 * documentation wins over inherited base facts without duplicating them.
 */
function mergeNamed<T extends {name: string}>(
  ...groups: readonly (readonly T[])[]
): T[] {
  const result: T[] = [];
  const names = new Set<string>();
  for (const group of groups) {
    for (const item of group) {
      if (!names.has(item.name)) {
        names.add(item.name);
        result.push(item);
      }
    }
  }
  return result;
}

/**
 * Collects class-level documentation from checker-resolved base classes, nearest
 * first. Declaration selection keeps declaration authority; built-in library
 * bases contribute no project metadata and stop the walk. When the context
 * carries a session cache, the walk follows cached per-class links instead of
 * re-resolving shared bases; the uncached walk below is the fallback.
 */
async function collectBaseDocumentation(
  classDeclaration: ClassDeclaration,
  startKey: string,
  context: MetadataContext
): Promise<BaseDocumentation[]> {
  if (context.baseDocumentationCache && context.snapshotId) {
    return context.baseDocumentationCache.collectBaseDocumentation(
      classDeclaration,
      startKey,
      {
        program: context.program,
        checker: context.checker,
        snapshotId: context.snapshotId,
      }
    );
  }

  const fragments: BaseDocumentation[] = [];
  const visited = new Set<string>();
  await walk(classDeclaration);
  return fragments;

  async function walk(declaration: ClassLikeDeclaration): Promise<void> {
    const base = await resolveBaseClass(declaration, context.checker);
    if (!base) return;
    const sourceFile = base.declaration.getSourceFile();
    const key = `${sourceFile.fileName}#${base.name}`;
    if (
      visited.has(key) ||
      (await context.program.isSourceFileDefaultLibrary(sourceFile))
    ) {
      return;
    }
    visited.add(key);
    fragments.push({
      ...collectClassDocumentation(base.declaration),
      declarationId: key,
    });
    await walk(base.declaration);
  }
}

// Match all member ranges of a source in one walk, keeping the first
// matching node just like findEvidenceNode. Avoid rescanning a wide class.
async function memberNodes(
  program: Program,
  members: WebComponentRecord['members']
): Promise<Map<DeclarationEvidence, Node>> {
  const byFile = Map.groupBy(members, (member) => member.declaration.fileName);
  const result = new Map<DeclarationEvidence, Node>();
  for (const [fileName, group] of byFile) {
    const file = await readProgramSource(program, fileName);
    if (!file) continue;
    const pending = Map.groupBy(
      group,
      (member) => member.declaration.range.start
    );

    function visit(node: Node): void {
      if (!pending.size) return;
      if (node.kind !== SyntaxKind.SourceFile) {
        const start = node.getStart(file);
        const matches = pending.get(start);
        if (matches) {
          for (const {declaration} of matches) {
            if (node.end === declaration.range.end && !result.has(declaration))
              result.set(declaration, node);
          }
          if (matches.every((member) => result.has(member.declaration)))
            pending.delete(start);
        }
      }
      node.forEachChild(visit);
    }

    visit(file);
  }

  return result;
}

async function findClassDeclaration(
  program: Program,
  evidence: DeclarationEvidence
): Promise<ClassDeclaration | undefined> {
  const node = await findEvidenceNode(program, evidence);
  return node && isClassDeclaration(node) ? node : undefined;
}

export async function findEvidenceNode(
  program: Program,
  evidence: DeclarationEvidence
): Promise<Node | undefined> {
  const sourceFile = await readProgramSource(program, evidence.fileName);
  if (!sourceFile) return undefined;
  function visit(node: Node): Node | undefined {
    if (
      node.kind !== SyntaxKind.SourceFile &&
      node.getStart(sourceFile) === evidence.range.start &&
      node.end === evidence.range.end
    ) {
      return node;
    }
    return node.forEachChild(visit);
  }
  return visit(sourceFile);
}
