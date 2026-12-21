import {
  isClassDeclaration,
  type ClassDeclaration,
  type SourceFile,
} from 'typescript/ast';

import {readProgramSource, countWork} from '../work.js';
import {mapInBatches} from '../batches.js';
import {
  frameworkNodes,
  frameworkClassSymbol,
  mergeFragment,
  declarationEvidence,
  type ClassLikeDeclaration,
  type ComponentFrameworkFragment,
  type FrameworkStrategy,
  type FrameworkStrategyContext,
} from './abstract.js';
import {litFrameworkStrategy} from './lit.js';
import {resolveConfigurations} from './member-configuration.js';
import {vanillaFrameworkStrategy} from './vanilla.js';

export {litFrameworkStrategy, LitFrameworkStrategy} from './lit.js';
export {
  vanillaFrameworkStrategy,
  VanillaFrameworkStrategy,
  registrationRenames,
  type RegistrationRenames,
} from './vanilla.js';
export type {
  ComponentFrameworkFragment,
  FrameworkEvidence,
  FrameworkEvidenceKind,
  FrameworkName,
  FrameworkStrategy,
  FrameworkStrategyContext,
} from './abstract.js';

export const builtInFrameworkStrategies: readonly FrameworkStrategy[] = [
  vanillaFrameworkStrategy,
  litFrameworkStrategy,
];

/** Only exclude a source when no built-in strategy can supply a write. */
export function mayConfigureMembers(source: SourceFile) {
  return (
    !source.isDeclarationFile &&
    builtInFrameworkStrategies.some((strategy) =>
      strategy.mayConfigureMembers?.(source)
    )
  );
}

export async function collectFrameworkMetadata(
  context: FrameworkStrategyContext,
  strategies: readonly FrameworkStrategy[] = builtInFrameworkStrategies,
  depth: 'index' | 'full' = 'full'
): Promise<ComponentFrameworkFragment[]> {
  countWork('strategyFiles', context.sourceFiles.length);
  // A class that looks inert in isolation may inherit HTMLElement via a
  // merged interface or module augmentation. Re-run ordinary classification
  // if another file registers a declaration from a screened input.
  const {screening, ...ordinary} = context;
  let externalTarget = false;
  const scan: FrameworkStrategyContext = screening
    ? {
        ...ordinary,
        registrationTarget(file: string, from: string, site) {
          context.registrationTarget?.(file, from, site);
          if (screening.files.has(file)) externalTarget = true;
        },
      }
    : context;
  const fragments = new Map<string, ComponentFrameworkFragment>();
  for (const strategy of strategies) {
    const collected =
      depth === 'index'
        ? await strategy.index(scan)
        : await strategy.collect(scan);
    if (
      screening &&
      (externalTarget ||
        collected.some((f) => screening.files.has(f.declaration.fileName)))
    ) {
      // Registration order breaks ties between duplicate tag names.
      const all = await mapInBatches(screening.all, 64, (name) =>
        readProgramSource(context.program, name)
      );
      return collectFrameworkMetadata(
        {...ordinary, sourceFiles: all.filter((file) => file !== undefined)},
        strategies,
        depth
      );
    }
    for (const fragment of collected) {
      const existing = fragments.get(fragment.declaration.id);
      if (existing) {
        mergeFragment(existing, fragment);
      } else {
        fragments.set(fragment.declaration.id, fragment);
      }
    }
  }
  const canonicalFragments = new Map<string, ComponentFrameworkFragment>();
  const files = new Map(
    context.sourceFiles.map((file) => [file.fileName, file])
  );
  const ordered = [...fragments.values()];
  const declarations = await mapInBatches(ordered, 128, (fragment) =>
    canonicalClassDeclaration(context, fragment, files)
  );

  for (const [index, fragment] of ordered.entries()) {
    const declaration = declarations[index];
    if (declaration) {
      fragment.declaration = declarationEvidence(declaration);
    }
    const existing = canonicalFragments.get(fragment.declaration.id);
    if (existing) {
      mergeFragment(existing, fragment);
    } else {
      canonicalFragments.set(fragment.declaration.id, fragment);
    }
  }

  // Resolve ownership after declaration pairing and before inheritance.
  // Supplementary writes carry their own evidence through recovery.
  for (const fragment of canonicalFragments.values()) {
    for (const write of fragment.configurationWrites ?? []) {
      if (write.kind === 'member') {
        write.configuration.owner = fragment.declaration.id;
      }
    }
  }

  await context.recovery?.supplement(
    context.checker,
    context.sourceFiles,
    canonicalFragments,
    strategies,
    context.selectedFiles
  );
  // Project once after pairing JS with declarations. Inheritance can replace
  // these mappings without losing independent facts such as observed names.
  for (const fragment of canonicalFragments.values()) {
    if (!fragment.configurationWrites) continue;
    const {attributes, members, issues} = fragment;
    const resolved = resolveConfigurations([fragment.configurationWrites]);
    fragment.independent = {attributes, members, issues};
    fragment.attributes = [...attributes, ...resolved.attributes];
    fragment.members = [...members, ...resolved.members];
    fragment.issues = [...issues, ...resolved.issues];
    fragment.memberConfigurations = resolved.configurations;
  }

  return [...canonicalFragments.values()];
}

async function canonicalClassDeclaration(
  context: FrameworkStrategyContext,
  fragment: ComponentFrameworkFragment,
  files: ReadonlyMap<string, SourceFile>
): Promise<ClassLikeDeclaration | undefined> {
  const sourceFile = files.get(fragment.declaration.fileName);
  if (!sourceFile) return undefined;
  const declaration = frameworkNodes(sourceFile).classes.find(
    (node) =>
      node.getStart(sourceFile) === fragment.declaration.range.start &&
      node.end === fragment.declaration.range.end
  );
  if (!declaration) {
    return undefined;
  }
  const symbol = await frameworkClassSymbol(context.checker, declaration);
  for (const handle of symbol.declarations) {
    const candidate = await handle.resolve();
    if (
      candidate &&
      candidate.getSourceFile().isDeclarationFile &&
      isClassDeclaration(candidate)
    ) {
      return candidate;
    }
  }

  const declarationFileName = fragment.declaration.fileName.replace(
    /\.(js|mjs|cjs)$/,
    (_extension, kind: string) =>
      ({js: '.d.ts', mjs: '.d.mts', cjs: '.d.cts'})[kind]!
  );
  const declarationSource = files.get(declarationFileName);
  const className = fragment.declaration.id.split('#').at(-1);
  return declarationSource?.statements.find(
    (statement): statement is ClassDeclaration =>
      isClassDeclaration(statement) && statement.name?.text === className
  );
}
