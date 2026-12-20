import {SymbolFlags} from 'typescript/async';
import type {Checker, Type} from 'typescript/async';
import {
  isArrayLiteralExpression,
  isCallExpression,
  isExpressionStatement,
  isGetAccessorDeclaration,
  isIdentifier,
  isNewExpression,
  isPropertyAccessExpression,
  isPropertyDeclaration,
  isPropertySignatureDeclaration,
  isReturnStatement,
  isSetAccessorDeclaration,
  isStringLiteralLikeNode,
  SyntaxKind,
  type ArrayLiteralExpression,
  type CallExpression,
  type GetAccessorDeclaration,
  type Node,
  type PropertyDeclaration,
  type SourceFile,
  type VariableDeclaration,
} from 'typescript/ast';

import {mapInBatches} from '../batches.js';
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
  resolveClassExpression,
  sourceRange,
  type ClassLikeDeclaration,
  type ComponentFrameworkFragment,
  type FrameworkStrategy,
  type FrameworkStrategyContext,
  type MutableFragment,
} from './abstract.js';

interface RegistryBinding {
  symbolId: number;
  declaration: VariableDeclaration;
}

export class VanillaFrameworkStrategy implements FrameworkStrategy {
  readonly name = 'vanilla';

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
    const htmlElement = supplementary
      ? undefined
      : await checker.resolveName('HTMLElement', SymbolFlags.Interface);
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
      const fragment = getOrCreateFragment(fragments, declaration);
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
      node.calls.filter(
        (call) =>
          isPropertyAccessExpression(call.expression) &&
          call.expression.name.text === 'define'
      )
    );
    const registrations = await mapInBatches(calls, 128, (call) =>
      recognizeDefinition(checker, call, registries, supplementary)
    );

    for (const registration of registrations) {
      if (!registration) continue;
      context.registrationTarget?.(registration.declaration.getSourceFile());
      const fragment = getOrCreateFragment(fragments, registration.declaration);
      addUnique(fragment.registrations, registration.evidence);
      addUnique(fragment.evidence, {
        kind: 'registration',
        strategy: 'vanilla',
        fileName: registration.evidence.fileName,
        range: registration.evidence.range,
      });
    }

    const mappings = nodes.flatMap((node) =>
      node.interfaces
        .filter((item) => item.name.text === 'HTMLElementTagNameMap')
        .flatMap((item) => [...item.members])
    );
    const targets = await mapInBatches(mappings, 128, async (member) => {
      if (
        !isPropertySignatureDeclaration(member) ||
        !isStringLiteralLikeNode(member.name) ||
        !member.type
      )
        return undefined;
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
      context.registrationTarget?.(declaration.getSourceFile());
      const fragment = getOrCreateFragment(fragments, declaration);
      const {fileName} = member.getSourceFile();
      const range = sourceRange(member);
      addUnique(fragment.registrations, {
        tagName,
        fileName,
        range,
        scope: 'global',
        strategy: 'vanilla',
      });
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

async function recognizeDefinition(
  checker: Checker,
  call: CallExpression,
  registries: ReadonlyMap<number, RegistryBinding>,
  supplementary = false
): Promise<
  | {declaration: ClassLikeDeclaration; evidence: RegistrationEvidence}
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
        return;
    }
    scope = 'global';
  } else {
    const symbol = await checker.getSymbolAtLocation(receiver);
    const binding = symbol ? registries.get(symbol.id) : undefined;
    if (!binding) {
      return undefined;
    }
    scope = 'custom';
    registryDeclarationId = declarationId(
      binding.declaration,
      binding.declaration.name.getText()
    );
  }

  const declaration = await resolveClassExpression(checker, classArgument);
  if (!declaration) {
    return undefined;
  }
  return {
    declaration,
    evidence: {
      tagName: tagName.text,
      fileName: call.getSourceFile().fileName,
      range: sourceRange(call),
      scope,
      ...(registryDeclarationId ? {registryDeclarationId} : {}),
      strategy: 'vanilla',
    },
  };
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
