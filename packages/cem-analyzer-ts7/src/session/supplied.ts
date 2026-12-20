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
  type TemplateEdit,
} from '../templates/method-edit.js';
import {mapInBatches} from '../batches.js';
import type {DiscoveryOperationOptions} from '../contracts.js';
import {collectConsumerProvenance} from '../discovery/discovery.js';
import {getAffectedModuleFiles} from '../graph/module-graph.js';
import type {ComponentRegistry} from '../registry/component-registry.js';
import type {RegistrationIndex} from '../registry/registration-index.js';
import type {DiscoverySnapshot} from './snapshot-factory.js';
import {inputsRead, suppliedSourceNames} from './project-context.js';
import {assertNotCancelled} from './operations.js';

function localModule(source: SourceFile): boolean {
  return (
    isExternalModule(source) &&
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

/** Undefined means that a local invalidation proof was unavailable. */
export async function changedInputs(
  before: Project,
  after: Project,
  options?: DiscoveryOperationOptions
) {
  const prior = before.parsedCommandLine;
  const next = after.parsedCommandLine;
  if (
    !isDeepStrictEqual(prior.options, next.options) ||
    !isDeepStrictEqual(prior.projectReferences, next.projectReferences)
  )
    return undefined;

  const oldNames = new Set<string>(await suppliedSourceNames(before.program));
  const newNames = new Set<string>(await suppliedSourceNames(after.program));
  const names = [...new Set([...oldNames, ...newNames])];
  const edits = new Map<string, TemplateEdit>();
  const changes = await mapInBatches(names, 64, async (file) => {
    assertNotCancelled(options);
    const old = oldNames.has(file)
      ? await before.program.getSourceFile(file)
      : undefined;
    const current = newNames.has(file)
      ? await after.program.getSourceFile(file)
      : undefined;
    if (oldNames.has(file) !== !!old || newNames.has(file) !== !!current)
      return false;
    if (old && current) {
      const metadata = await before.program.getSourceFileMetadata(file);
      if (
        !metadata ||
        !isDeepStrictEqual(
          metadata,
          await after.program.getSourceFileMetadata(file)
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
  before: DiscoverySnapshot & {index?: RegistrationIndex | undefined},
  after: DiscoverySnapshot & {index?: RegistrationIndex | undefined},
  changes: string[],
  previous: ComponentRegistry,
  registry: ComponentRegistry,
  edited: ReadonlySet<string> = new Set()
): Promise<void> {
  const affected = new Set<string>();
  for (const graph of [
    before.graph,
    before.indexGraph,
    after.graph,
    after.indexGraph,
  ]) {
    if (!graph) continue;
    for (const file of getAffectedModuleFiles(graph, changes)) {
      affected.add(file);
    }
  }
  // An unchanged global augmentation can expose a changed dependency to
  // consumers outside the reverse import graph.
  const unbounded = await mapInBatches([...affected], 64, async (file) => {
    const source = await after.project.program.getSourceFile(file);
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
    return;
  const copies = [...registry.enrichedRecords()].map((record) => {
    const copy = {...record};
    delete copy.consumerProvenance;
    return copy;
  });
  await collectConsumerProvenance(copies, after.graph.modules, after.collector);
  for (const copy of copies) {
    const record = registry.getEnriched(copy.declarationEvidence.id)!;
    if (
      !isDeepStrictEqual(record.consumerProvenance, copy.consumerProvenance)
    ) {
      registry.setEnriched(copy);
    }
  }
}
