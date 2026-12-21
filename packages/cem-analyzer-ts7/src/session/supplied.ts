import {isDeepStrictEqual} from 'node:util';
import {
  isExpressionStatement,
  isExternalModule,
  isIdentifier,
  isNumericLiteral,
  isStringLiteral,
  isTaggedTemplateExpression,
  isTemplateExpression,
  type SourceFile,
} from 'typescript/ast';
import type {Project} from 'typescript/async';

import {
  methodTemplateEdit,
  observedBindingEdit,
  type TemplateEdit,
} from '../templates/method-edit.js';
import {mapInBatches, settledValue} from '../batches.js';
import type {DiscoveryOperationOptions} from '../contracts.js';
import {
  collectConsumerProvenance,
  type ConsumerExports,
} from '../discovery/discovery.js';
import {
  readProgramSource,
  readProgramMetadata,
  countWork,
  decision,
} from '../work.js';
import {implementationEdit, sideEffectEdit} from './implementation-edit.js';
import {lookup} from '../graph/lookup.js';
import {getModuleSpecifiers, usageKey} from '../graph/module-graph.js';
import type {ComponentRegistry} from '../registry/component-registry.js';
import type {DiscoverySnapshot} from './snapshot-factory.js';
import {
  inputsRead,
  suppliedSourceNames,
  type SuppliedProgram,
} from './project-context.js';
import {augmentation, type SourceEffects} from './source-effects.js';
import type {SessionState} from './state.js';
import {assertNotCancelled} from './operations.js';

function localModule(source: SourceFile): boolean {
  return (
    !augmentation(source) &&
    !source.moduleAugmentations.length &&
    !source.ambientModuleNames.length &&
    !source.referencedFiles.length &&
    !source.typeReferenceDirectives.length &&
    !source.libReferenceDirectives.length
  );
}

// A standalone template with simple substitutions cannot declare a component
// or register a class. Anything outside it must retain both text and position.
function discoveryInputs(file: SourceFile) {
  return file.statements.map((statement) => {
    if (
      isExpressionStatement(statement) &&
      isTaggedTemplateExpression(statement.expression)
    ) {
      const {tag, template} = statement.expression;
      if (
        isIdentifier(tag) &&
        isTemplateExpression(template) &&
        template.templateSpans.every(
          ({expression}) =>
            isIdentifier(expression) ||
            isStringLiteral(expression) ||
            isNumericLiteral(expression)
        )
      ) {
        return [file.text.slice(statement.pos, template.pos)];
      }
    }
    return [statement.pos, file.text.slice(statement.pos, statement.end)];
  });
}

function resolutionInputs(file: SourceFile) {
  return [
    isExternalModule(file),
    file.ambientModuleNames,
    file.referencedFiles,
    file.typeReferenceDirectives,
    file.libReferenceDirectives,
  ];
}

function uncertain(reason: string) {
  decision(reason);
  return undefined;
}

export interface ObservedEdits {
  reordered: string[];
  files: string[];
  edits: Map<string, TemplateEdit>;
  importers: string[];
  usage: Map<string, readonly string[]>;
  added: string[];
  removed: string[];
}

/** Validate the observed sources against the actual predecessor and candidate.
 * Neither syntactic damage nor shared semantics revoke file observation. */
export async function observedEdits(
  previous: SessionState,
  supplied: SuppliedProgram,
  scope: ReadonlySet<string>,
  effects: SourceEffects | undefined
): Promise<ObservedEdits | undefined> {
  const {documentEdit: change, project} = supplied;
  if (
    !change ||
    change.baseSnapshotId !== previous.snapshotId ||
    !supplied.assertCurrent ||
    !supplied.validate ||
    !isDeepStrictEqual(supplied.scope, [...scope])
  )
    return uncertain('observation-mismatch');

  supplied.assertCurrent();
  const prior = previous.project.parsedCommandLine;
  const next = project.parsedCommandLine;
  const before = previous.project.program;
  const after = project.program;
  const artifacts = previous.recovery.artifacts;
  if (
    !isDeepStrictEqual(prior.options, next.options) ||
    !isDeepStrictEqual(prior.projectReferences, next.projectReferences) ||
    !isDeepStrictEqual(prior.fileNames, next.fileNames) ||
    !isDeepStrictEqual(prior.raw, next.raw)
  )
    return uncertain('configuration-changed');
  if (
    !artifacts.matchesOverlays(
      supplied.metadataOverlays,
      previous.metadataOverlays
    )
  )
    return uncertain('metadata-changed');

  const result: ObservedEdits = {
    files: [],
    edits: new Map(),
    importers: [],
    usage: new Map(),
    added: [],
    removed: [],
    reordered: [],
  };
  countWork('membershipChecks');
  const oldNames = await suppliedSourceNames(before);
  const names = await suppliedSourceNames(after);
  if (!isDeepStrictEqual(oldNames, names)) {
    const earlier = new Set(oldNames);
    const later = new Set(names);
    result.added = names.filter((file) => !earlier.has(file));
    result.removed = oldNames.filter((file) => !later.has(file));
    if (!effects) return uncertain('unknown-augmentation-order');
    result.reordered = effects.reordered(
      oldNames,
      names,
      later,
      previous.references?.writers
    );
    if (result.reordered.length) decision('augmentation-order-changed');
  }
  const seen = new Set<string>();
  for (const {fileName, previousText, text} of [
    change,
    ...(change.others ?? []),
  ]) {
    if (
      !previous.sourceFiles.has(fileName) ||
      artifacts.observations.has(fileName) ||
      seen.has(fileName)
    )
      return uncertain('source-outside-observation');
    seen.add(fileName);
    const sources = await Promise.allSettled([
      readProgramSource(before, fileName),
      readProgramSource(after, fileName),
      readProgramMetadata(before, fileName),
      readProgramMetadata(after, fileName),
    ]);
    supplied.assertCurrent();
    const old = settledValue(sources[0]);
    const current = settledValue(sources[1]);
    const info = settledValue(sources[2]);
    if (
      !old ||
      !current ||
      old.isDeclarationFile ||
      current.isDeclarationFile ||
      !info ||
      !isDeepStrictEqual(info, settledValue(sources[3])) ||
      old.fileName !== fileName ||
      current.fileName !== fileName ||
      old.scriptKind !== current.scriptKind ||
      old.canonicalSourceFileName !== current.canonicalSourceFileName ||
      old.text !== previousText ||
      current.text !== text
    )
      return uncertain('source-mismatch');
    if (old.text === current.text) continue;
    // Reference directives may introduce a script with no module edge.
    // Its augmentations have no contribution in the module index.
    if (!lookup(previous.indexGraph ?? previous.graph).modules.has(fileName))
      return uncertain('unindexed-source');
    result.files.push(fileName);
    const binding = await observedBindingEdit(
      old,
      current,
      previous.project.checker,
      project.checker
    );
    if (binding) {
      result.edits.set(fileName, binding);
      continue;
    }
    if (!isDeepStrictEqual(resolutionInputs(old), resolutionInputs(current)))
      return uncertain('resolution-context-changed');
    const priorUses = getModuleSpecifiers(old).map(usageKey);
    if (
      !isDeepStrictEqual(priorUses, getModuleSpecifiers(current).map(usageKey))
    ) {
      result.usage.set(fileName, priorUses);
      result.importers.push(fileName);
      const shift =
        implementationEdit(old, current) ?? sideEffectEdit(old, current);
      if (shift) result.edits.set(fileName, shift);
    } else {
      const body = implementationEdit(old, current);
      if (body) result.edits.set(fileName, body);
    }
  }
  if (
    (result.added.length || result.removed.length || result.reordered.length) &&
    !result.importers.length
  )
    return uncertain('membership-changed');
  // A new ambient provider can repair an unchanged unresolved edge.
  // Removed providers can have the inverse effect, including wildcards.
  for (const [program, files] of [
    [before, result.removed],
    [after, result.added],
  ] as const) {
    for (const file of files) {
      const source = await readProgramSource(program, file);
      if (!source || source.ambientModuleNames.length)
        return uncertain('ambient-membership');
    }
  }
  return result;
}

/** Undefined means that a local invalidation proof was unavailable. */
export async function changedInputs(
  previous: SessionState,
  after: Project,
  options?: DiscoveryOperationOptions
) {
  const before = previous.project;
  const prior = before.parsedCommandLine;
  const next = after.parsedCommandLine;
  if (
    !isDeepStrictEqual(prior.options, next.options) ||
    !isDeepStrictEqual(prior.projectReferences, next.projectReferences)
  )
    return undefined;

  const left = await suppliedSourceNames(before.program);
  const right = await suppliedSourceNames(after.program);
  const oldNames = new Set(left);
  const newNames = new Set(right);
  if (
    !isDeepStrictEqual(left, right) &&
    previous.contributions?.effects.reordered(
      left,
      right,
      newNames,
      previous.references?.writers
    ).length
  )
    return uncertain('augmentation-order-changed');
  const names = [...new Set([...oldNames, ...newNames])];
  const edits = new Map<string, TemplateEdit>();
  const changes = await mapInBatches(names, 64, async (file) => {
    assertNotCancelled(options);
    const old = oldNames.has(file)
      ? await readProgramSource(before.program, file)
      : undefined;
    const current = newNames.has(file)
      ? await readProgramSource(after.program, file)
      : undefined;
    if (oldNames.has(file) !== !!old || newNames.has(file) !== !!current)
      return false;
    if (old && current) {
      const metadata = await readProgramMetadata(before.program, file);
      if (
        !metadata ||
        !isDeepStrictEqual(
          metadata,
          await readProgramMetadata(after.program, file)
        ) ||
        old.scriptKind !== current.scriptKind ||
        old.fileName !== current.fileName ||
        old.canonicalSourceFileName !== current.canonicalSourceFileName
      )
        return false;
      if (old.text === current.text) return true;
      const edit = methodTemplateEdit(old, current);
      if (edit) {
        edits.set(file, edit);
        return true;
      }
    }
    if ((old && !localModule(old)) || (current && !localModule(current)))
      return false;
    if (
      old &&
      current &&
      isDeepStrictEqual(discoveryInputs(old), discoveryInputs(current))
    )
      return true;
    return file;
  });
  inputsRead(after.program);
  if (changes.includes(false)) return undefined;
  return {files: changes.filter((change) => typeof change === 'string'), edits};
}

/** Include additions and removals, redirects and changes to package identity. */
export function graphChanges(
  before: DiscoverySnapshot,
  after: DiscoverySnapshot,
  inputs: string[]
): string[] {
  const old = before.indexGraph ?? before.graph;
  const current = after.indexGraph ?? after.graph;
  const remaining = new Map(
    old.modules.map((module) => [module.fileName, module])
  );
  const changed = new Set(inputs);
  if (before.references && after.references) {
    for (const name of before.references.redirectedTo(after.references))
      changed.add(name);
  }
  for (const module of current.modules) {
    const prior = remaining.get(module.fileName);
    if (
      !prior ||
      prior.dependencies !== module.dependencies ||
      prior.packageName !== module.packageName ||
      prior.packageVersion !== module.packageVersion
    ) {
      changed.add(module.fileName);
    }
    remaining.delete(module.fileName);
  }
  return [...changed, ...remaining.keys()];
}

export async function retainRecords(
  before: SessionState,
  after: SessionState,
  changes: string[],
  previous: ComponentRegistry,
  registry: ComponentRegistry,
  edited: ReadonlySet<string> = new Set()
): Promise<ConsumerExports | undefined> {
  const affected = new Set<string>();
  for (const graph of new Set([
    before.graph,
    before.indexGraph,
    after.graph,
    after.indexGraph,
  ])) {
    if (!graph) continue;
    for (const file of lookup(graph).affected(changes, 'all')) {
      affected.add(file);
    }
  }
  // The unobserved path has no per-element proof. Apply the same
  // declaration boundary to both programs before retaining any record.
  for (const snapshot of [before, after]) {
    const effect = snapshot.contributions?.effects.impact(
      affected,
      snapshot.references
    );
    if (effect) return;
  }
  // An unchanged global augmentation can expose a changed dependency to
  // consumers outside the reverse import graph.
  const unbounded = await mapInBatches([...affected], 64, async (file) => {
    const source = await readProgramSource(after.project.program, file);
    return source && !localModule(source);
  });
  if (unbounded.some(Boolean)) return;

  for (const file of edited) affected.add(file);
  const eligible = new Set<string>();
  for (const entry of after.index!.values()) {
    const id = entry.declaration.id;
    if (isDeepStrictEqual(before.index!.get(id), entry)) eligible.add(id);
  }
  // An unchanged registration module may also import a changed sibling.
  // Entry equality proves the target and ranges independently per component.
  registry.retainFrom(
    previous,
    eligible,
    affected,
    new Set([...changes, ...edited])
  );

  // Aliases can appear or disappear with the consumer scope. Never write into
  // a record held by a reader of the previous view.
  if (
    !changes.length &&
    isDeepStrictEqual(before.graph.modules, after.graph.modules)
  )
    return before.consumerExports;
  const copies = [...registry.enrichedRecords()].map((record) => {
    const copy = {...record};
    delete copy.consumerProvenance;
    return copy;
  });
  if (!copies.length) return;
  const aliases = await collectConsumerProvenance(
    copies,
    after.graph.modules,
    after.collector,
    (id) => after.index!.get(id)?.declaration
  );
  for (const copy of copies) {
    const record = registry.getEnriched(copy.declarationEvidence.id)!;
    if (
      !isDeepStrictEqual(record.consumerProvenance, copy.consumerProvenance)
    ) {
      registry.setEnriched(copy);
    }
  }
  return aliases;
}
