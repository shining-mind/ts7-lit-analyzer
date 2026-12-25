import {SymbolFlags} from 'typescript/async';
import type {Checker, Type} from 'typescript/async';
import {
  isArrayLiteralExpression,
  isCallExpression,
  isExpressionStatement,
  isExportDeclaration,
  isGetAccessorDeclaration,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isNewExpression,
  isPropertyAccessExpression,
  isPropertyDeclaration,
  isPropertySignatureDeclaration,
  isReturnStatement,
  isSetAccessorDeclaration,
  isStringLiteralLikeNode,
  isVariableDeclaration,
  SyntaxKind,
  type ArrayLiteralExpression,
  type CallExpression,
  type GetAccessorDeclaration,
  type InterfaceDeclaration,
  type Node,
  type PropertyDeclaration,
  type SourceFile,
  type VariableDeclaration,
} from 'typescript/ast';

import {mapInBatches, settledValue} from '../batches.js';
import {countWork} from '../work.js';
import type {RegistrationEvidence} from '../contracts.js';
import {collectClassDocumentation} from '../discovery/jsdoc.js';
import {
  addFramework,
  addUnique,
  classFromSymbol,
  strategyNodes,
  declarationId,
  frameworkInstanceType,
  getOrCreateFragment,
  inheritsFrom,
  isStatic,
  perChecker,
  resolveClassExpression,
  sourceRange,
  type ClassLikeDeclaration,
  type ComponentFrameworkFragment,
  type FrameworkStrategy,
  type FrameworkStrategyContext,
  type ImportedRegistration,
  type MutableFragment,
} from './abstract.js';

interface RegistryBinding {
  symbolId: number;
  declaration: VariableDeclaration;
}

export class VanillaFrameworkStrategy implements FrameworkStrategy {
  readonly name = 'vanilla';

  staticConfiguration(name: string) {
    return name === 'observedAttributes' ? ('unsupported' as const) : undefined;
  }

  isCandidateCall(call: CallExpression) {
    return (
      isPropertyAccessExpression(call.expression) &&
      call.expression.name.text === 'define'
    );
  }

  index(
    context: FrameworkStrategyContext
  ): Promise<ComponentFrameworkFragment[]> {
    return this.scan(context, 'index');
  }

  collect(
    context: FrameworkStrategyContext
  ): Promise<ComponentFrameworkFragment[]> {
    return this.scan(context, 'full');
  }

  private async scan(
    context: FrameworkStrategyContext,
    depth: 'index' | 'full'
  ): Promise<ComponentFrameworkFragment[]> {
    const {checker, supplementary} = context;
    const fragments = new Map<string, MutableFragment>();
    const nodes = strategyNodes(context);
    const classes = nodes.flatMap((node) => node.classes);
    const maps = nodes.flatMap((node) =>
      node.interfaces.filter(
        (item) => item.name.text === 'HTMLElementTagNameMap'
      )
    );

    const [element, entries] = await Promise.allSettled([
      supplementary
        ? undefined
        : checker.resolveName('HTMLElement', SymbolFlags.Interface),
      globalMappings(context, maps),
    ]);

    const htmlElement = settledValue(element);
    const mappings = settledValue(entries);
    if (!htmlElement && !supplementary) {
      return [];
    }

    const matches = await mapInBatches(classes, 128, async (declaration) => {
      if (
        supplementary &&
        !declaration.members.some(
          (m) =>
            (isGetAccessorDeclaration(m) || isPropertyDeclaration(m)) &&
            isStatic(m) &&
            isIdentifier(m.name) &&
            m.name.text === 'observedAttributes'
        )
      )
        return;
      const instanceType = await frameworkInstanceType(checker, declaration);
      if (
        !instanceType ||
        (!supplementary &&
          (!htmlElement ||
            !(await inheritsFrom(
              checker,
              instanceType,
              (symbol) => symbol.id === htmlElement.id
            ))))
      )
        return undefined;
      return {declaration, instanceType};
    });

    for (const match of matches) {
      if (!match) continue;
      const {declaration, instanceType} = match;
      const fragment = getOrCreateFragment(
        fragments,
        declaration,
        supplementary
      );
      if (!supplementary) addFramework(fragment, 'vanilla', declaration);
      if (depth === 'full') {
        await collectObservedAttributes(fragment, declaration, instanceType);
        if (supplementary) continue;
        const documentation = collectClassDocumentation(declaration);
        for (const event of documentation.events) {
          addUnique(fragment.events, event);
        }
        for (const item of documentation.evidence) {
          if (
            item.kind === 'inline-event' ||
            item.tagName === 'fires' ||
            item.tagName === 'event'
          ) {
            addUnique(fragment.evidence, {
              kind: 'event',
              strategy: 'vanilla',
              fileName: item.fileName,
              range: item.range,
            });
          }
        }
      }
    }

    const registries = supplementary
      ? new Map<number, RegistryBinding>()
      : await collectRegistryBindings(
          checker,
          nodes.flatMap((node) => node.variables)
        );
    const calls = nodes.flatMap((node) =>
      node.calls.filter(this.isCandidateCall)
    );
    const registrations = await mapInBatches(calls, 128, (call) =>
      recognizeDefinition(checker, call, registries, !!supplementary, context)
    );

    for (const registration of registrations) {
      if (!registration) continue;
      const fragment = getOrCreateFragment(
        fragments,
        registration.declaration,
        supplementary
      );
      context.registrationTarget?.(
        fragment.declaration.fileName,
        registration.evidence.fileName,
        {
          id: fragment.declaration.id,
          evidence: registration.evidence,
          ...(registration.binding && {binding: registration.binding}),
        }
      );
      addUnique(fragment.registrations, registration.evidence);
      addUnique(fragment.evidence, {
        kind: 'registration',
        strategy: 'vanilla',
        fileName: registration.evidence.fileName,
        range: registration.evidence.range,
      });
    }

    const targets = await mapInBatches(mappings, 128, async (member) => {
      if (
        !isPropertySignatureDeclaration(member) ||
        !isStringLiteralLikeNode(member.name) ||
        !member.type
      )
        return undefined;
      countWork('registrationChecks');
      const type = await checker.getTypeAtLocation(member.type);
      const symbol = await type.getSymbol();
      const declaration = symbol ? await classFromSymbol(symbol) : undefined;
      return declaration
        ? {declaration, member, tagName: member.name.text}
        : undefined;
    });

    for (const target of targets) {
      if (!target) continue;
      const {declaration, member, tagName} = target;
      const fragment = getOrCreateFragment(
        fragments,
        declaration,
        supplementary
      );
      const {fileName} = member.getSourceFile();
      const range = sourceRange(member);
      const evidence: RegistrationEvidence = {
        tagName,
        fileName,
        range,
        scope: 'global',
        strategy: 'vanilla',
      };
      context.registrationTarget?.(fragment.declaration.fileName, fileName, {
        id: fragment.declaration.id,
        evidence,
      });
      addUnique(fragment.registrations, evidence);
      addUnique(fragment.evidence, {
        kind: 'tag-name-map',
        strategy: 'vanilla',
        fileName,
        range,
      });
    }

    return [...fragments.values()].filter((fragment) =>
      supplementary
        ? fragment.registrations.length > 0 || fragment.attributes.length > 0
        : fragment.frameworks.includes('vanilla')
    );
  }
}

export const vanillaFrameworkStrategy: FrameworkStrategy =
  new VanillaFrameworkStrategy();

const tagMapDeclarations = perChecker(async (checker) => {
  const symbol = await checker.resolveName(
    'HTMLElementTagNameMap',
    SymbolFlags.Type
  );
  return Map.groupBy(symbol?.declarations ?? [], (handle) => handle.path);
});

async function globalMappings(
  {checker, program}: FrameworkStrategyContext,
  candidates: readonly InterfaceDeclaration[]
) {
  if (!candidates.length) {
    return [];
  }

  // Resolve only the global symbol's declarations in files already in this
  // scan. A single file may also contain a module-local map with the same name.
  const byPath = await tagMapDeclarations(checker, program);
  const paths = new Set(candidates.map((item) => item.getSourceFile().path));
  const declarations = new Set<Node>();
  for (const path of paths) {
    for (const handle of byPath.get(path) ?? []) {
      const node = await handle.resolve();
      if (node) {
        declarations.add(node);
      }
    }
  }

  return candidates.flatMap((item) =>
    declarations.has(item) ? [...item.members] : []
  );
}

async function collectObservedAttributes(
  fragment: MutableFragment,
  declaration: ClassLikeDeclaration,
  instanceType: Type
): Promise<void> {
  for (const member of declaration.members) {
    if (
      (!isPropertyDeclaration(member) && !isGetAccessorDeclaration(member)) ||
      !isStatic(member) ||
      !isIdentifier(member.name) ||
      member.name.text !== 'observedAttributes'
    ) {
      continue;
    }
    const observedAttributes = getObservedAttributesArray(member);
    if (!observedAttributes) {
      continue;
    }
    for (const element of observedAttributes.elements) {
      if (!isStringLiteralLikeNode(element)) {
        continue;
      }
      const memberName = await findObservedAttributeMember(
        instanceType,
        element.text
      );
      if (!memberName) {
        continue;
      }
      addUnique(fragment.attributes, {
        name: element.text,
        fieldName: memberName,
      });
      addUnique(fragment.evidence, {
        kind: 'observed-attribute',
        strategy: 'vanilla',
        fileName: element.getSourceFile().fileName,
        range: sourceRange(element),
        memberName,
        attributeName: element.text,
      });
    }
  }
}

export function getObservedAttributesArray(
  member: PropertyDeclaration | GetAccessorDeclaration
): ArrayLiteralExpression | undefined {
  if (isPropertyDeclaration(member)) {
    return member.initializer && isArrayLiteralExpression(member.initializer)
      ? member.initializer
      : undefined;
  }
  for (const statement of member.body?.statements ?? []) {
    if (
      isReturnStatement(statement) &&
      statement.expression &&
      isArrayLiteralExpression(statement.expression)
    ) {
      return statement.expression;
    }
  }
  return undefined;
}

async function findObservedAttributeMember(
  instanceType: Type,
  attributeName: string
): Promise<string | undefined> {
  const candidates = [attributeName, camelCase(attributeName)];
  for (const name of candidates) {
    const symbol = await instanceType.getProperty(name);
    if (!symbol) {
      continue;
    }
    for (const handle of symbol.declarations) {
      const declaration = await handle.resolve();
      if (
        declaration &&
        (isGetAccessorDeclaration(declaration) ||
          isSetAccessorDeclaration(declaration)) &&
        !hasVisibilityModifier(declaration)
      ) {
        return name;
      }
    }
  }
  return undefined;
}

async function collectRegistryBindings(
  checker: Checker,
  variables: readonly VariableDeclaration[]
): Promise<Map<number, RegistryBinding>> {
  const candidates = variables.filter(
    (node) =>
      node.initializer &&
      isNewExpression(node.initializer) &&
      isIdentifier(node.initializer.expression) &&
      node.initializer.expression.text === 'CustomElementRegistry'
  );
  const symbols = await mapInBatches(candidates, 128, (node) =>
    checker.getSymbolOfDeclaration(node)
  );
  const bindings = new Map<number, RegistryBinding>();
  for (const [index, symbol] of symbols.entries()) {
    bindings.set(symbol.id, {
      symbolId: symbol.id,
      declaration: candidates[index],
    });
  }

  return bindings;
}

/**
 * A trailing block of standalone define calls contains no declarations.
 * Changing just their tag literals leaves all other indexed ranges intact.
 */
function trailingDefinitions(file: SourceFile) {
  const calls = [];
  for (let i = file.statements.length - 1; i >= 0; i--) {
    const statement = file.statements[i];
    if (!isExpressionStatement(statement)) break;
    const call = statement.expression;
    if (
      !isCallExpression(call) ||
      !isPropertyAccessExpression(call.expression) ||
      !isIdentifier(call.expression.expression) ||
      call.expression.expression.text !== 'customElements' ||
      call.expression.name.text !== 'define' ||
      call.arguments.length !== 2 ||
      !isIdentifier(call.arguments[1])
    )
      break;
    const tag = call.arguments[0];
    if (!isStringLiteralLikeNode(tag) || tag.kind !== SyntaxKind.StringLiteral)
      break;
    const raw = tag.getText(file);
    if (raw.length < 2 || raw.at(-1) !== raw[0]) break;
    calls.push({tag, range: sourceRange(call)});
  }
  return calls.reverse();
}

export type RegistrationRenames = ReadonlyMap<
  number,
  Pick<RegistrationEvidence, 'tagName' | 'range'>
>;

export function registrationRenames(
  before: SourceFile,
  after: SourceFile
): RegistrationRenames | undefined {
  const oldCalls = trailingDefinitions(before);
  const newCalls = trailingDefinitions(after);
  if (!oldCalls.length || oldCalls.length !== newCalls.length) return undefined;
  let left = 0;
  let right = 0;
  const edits = new Map<
    number,
    Pick<RegistrationEvidence, 'tagName' | 'range'>
  >();
  for (const [i, old] of oldCalls.entries()) {
    const current = newCalls[i];
    if (
      before.text.slice(left, old.tag.getStart(before)) !==
      after.text.slice(right, current.tag.getStart(after))
    )
      return undefined;
    left = old.tag.end;
    right = current.tag.end;
    edits.set(old.range.start, {
      tagName: current.tag.text,
      range: current.range,
    });
  }
  return before.text.slice(left) === after.text.slice(right)
    ? edits
    : undefined;
}

type Bindings = Map<string, ImportedRegistration>;

// A module containing only imports and calls cannot shadow an imported
// class at a top-level registration site. All other cases still use TS7.
const importedClasses = new WeakMap<SourceFile, Bindings>();
function importedClass(call: CallExpression, name: string) {
  const file = call.getSourceFile();
  if (!isExpressionStatement(call.parent) || call.parent.parent !== file)
    return;
  let bindings = importedClasses.get(file);
  if (!bindings) {
    bindings = new Map();
    const seen = new Set<string>();
    for (const statement of file.statements) {
      if (isExpressionStatement(statement) || isExportDeclaration(statement))
        continue;
      if (
        !isImportDeclaration(statement) ||
        !isStringLiteralLikeNode(statement.moduleSpecifier)
      ) {
        bindings.clear();
        break;
      }
      const specifier = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      const add = (local: string, imported: string) => {
        if (seen.has(local)) bindings!.delete(local);
        else bindings!.set(local, {specifier, name: imported});
        seen.add(local);
      };
      if (clause?.name) add(clause.name.text, 'default');
      const items = clause?.namedBindings;
      if (items && isNamedImports(items)) {
        for (const entry of items.elements)
          add(entry.name.text, (entry.propertyName ?? entry.name).text);
      } else if (items) {
        seen.add(items.name.text);
        bindings.delete(items.name.text);
      }
    }
    importedClasses.set(file, bindings);
  }
  return bindings.get(name);
}

async function recognizeDefinition(
  checker: Checker,
  call: CallExpression,
  registries: ReadonlyMap<number, RegistryBinding>,
  supplementary: boolean,
  context: FrameworkStrategyContext
): Promise<
  | {
      declaration: ClassLikeDeclaration;
      evidence: RegistrationEvidence;
      binding?: ImportedRegistration;
    }
  | undefined
> {
  if (
    !isPropertyAccessExpression(call.expression) ||
    call.expression.name.text !== 'define'
  ) {
    return undefined;
  }
  const tagName = call.arguments[0];
  const classArgument = call.arguments[1];
  if (
    !tagName ||
    !isStringLiteralLikeNode(tagName) ||
    !classArgument ||
    !isIdentifier(classArgument)
  ) {
    return undefined;
  }

  const receiver = call.expression.expression;
  if (!isIdentifier(receiver)) {
    return undefined;
  }
  // A look-alike registry can mutate the constructor it receives.
  // Never borrow its implementation metadata to confirm an attribute.
  const unverified = () => {
    if (supplementary)
      context.rejectSupplement?.(
        declarationId(call, classArgument.text),
        'identity'
      );
    return undefined;
  };
  let scope: 'global' | 'custom';
  let registryDeclarationId: string | undefined;
  if (receiver.text === 'customElements') {
    if (supplementary) {
      if (
        await checker.resolveName(
          receiver.text,
          SymbolFlags.Value | SymbolFlags.Alias,
          receiver,
          true
        )
      )
        return unverified();
    }
    scope = 'global';
  } else {
    const symbol = await checker.getSymbolAtLocation(receiver);
    let binding = symbol ? registries.get(symbol.id) : undefined;
    // A global script may supply a registry outside the incrementally
    // selected files. Consult the current symbol only inside this graph.
    if (!binding && symbol && context.indexedFiles) {
      for (const handle of symbol.declarations) {
        const node = await handle.resolve();
        if (
          !node ||
          !isVariableDeclaration(node) ||
          !context.indexedFiles.has(node.getSourceFile().fileName)
        )
          continue;
        binding = (await collectRegistryBindings(checker, [node])).get(
          symbol.id
        );
        if (binding) break;
      }
    }
    if (!binding) return unverified();
    scope = 'custom';
    registryDeclarationId = declarationId(
      binding.declaration,
      binding.declaration.name.getText()
    );
  }

  const evidence: RegistrationEvidence = {
    tagName: tagName.text,
    fileName: call.getSourceFile().fileName,
    range: sourceRange(call),
    scope,
    ...(registryDeclarationId ? {registryDeclarationId} : {}),
    strategy: 'vanilla',
  };
  const binding =
    scope === 'global' &&
    context.registrationTarget &&
    importedClass(call, classArgument.text);
  if (binding && context.retainRegistration?.(binding, evidence)) {
    countWork('registrationReuses');
    return;
  }
  countWork('registrationChecks');
  const declaration = await resolveClassExpression(
    checker,
    classArgument,
    supplementary
  );
  if (!declaration) return;
  return {declaration, evidence, ...(binding && {binding})};
}

function hasVisibilityModifier(node: Node): boolean {
  if (!('modifiers' in node)) {
    return false;
  }
  const modifiers = node.modifiers;
  return (
    Array.isArray(modifiers) &&
    modifiers.some(
      (modifier) =>
        modifier.kind === SyntaxKind.PrivateKeyword ||
        modifier.kind === SyntaxKind.ProtectedKeyword
    )
  );
}

function camelCase(attributeName: string): string {
  return attributeName.replace(/-([a-z])/g, (_, letter: string) =>
    letter.toUpperCase()
  );
}
