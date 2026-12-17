import {
  assignedMaps,
  importedBase,
  verifiedCall,
  verifiedHelpers,
} from './lit-supplement.js';
import type {Checker} from 'typescript/async';
import {
  isArrayLiteralExpression,
  isCallExpression,
  isDecorator,
  isGetAccessorDeclaration,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isPropertyDeclaration,
  isReturnStatement,
  isSpreadAssignment,
  isStringLiteralLikeNode,
  SyntaxKind,
  type CallExpression,
  type Decorator,
  type GetAccessorDeclaration,
  type ImportDeclaration,
  type Node,
  type PropertyDeclaration,
  type SourceFile,
} from 'typescript/ast';

import {mapInBatches} from '../batches.js';
import {
  addFramework,
  createFragment,
  addUnique,
  strategyNodes,
  mergeFragment,
  declarationEvidence,
  frameworkInstanceType,
  getOrCreateFragment,
  inheritsFrom,
  isStatic,
  referencedSymbol,
  resolveClassExpression,
  sourceRange,
  type ClassLikeDeclaration,
  type ComponentFrameworkFragment,
  type FrameworkStrategy,
  type FrameworkStrategyContext,
  type MutableFragment,
} from './abstract.js';
import {
  addReactiveProperty,
  literalKey,
  type OptionReference,
} from './lit-options.js';

interface DecoratorIdentity {
  customElement: Set<number>;
  property: Set<number>;
  state: Set<number>;
  local: boolean;
}

export class LitFrameworkStrategy implements FrameworkStrategy {
  readonly name = 'lit';
  isFrameworkModule(specifier: string) {
    return ['lit', 'lit-element', '@lit/reactive-element'].includes(specifier);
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
    const {checker, sourceFiles, supplementary = false} = context;
    const litClasses = await collectLitClassIdentities(
      checker,
      sourceFiles,
      supplementary
    );
    const decorators = await collectDecoratorIdentities(
      checker,
      sourceFiles,
      supplementary
    );
    const fragments = new Map<string, MutableFragment>();

    const references: OptionReference[] | undefined = supplementary
      ? []
      : undefined;
    const nodes = strategyNodes(context);
    const classes = nodes.flatMap((node) => node.classes);
    const groups = await mapInBatches(classes, 128, async (declaration) => {
      const instanceType = supplementary
        ? undefined
        : await frameworkInstanceType(checker, declaration);
      const isLit = supplementary
        ? await importedBase(checker, declaration, litClasses)
        : instanceType !== undefined &&
          (await inheritsFrom(checker, instanceType, (symbol) =>
            litClasses.has(symbol.id)
          ));
      if (
        !isLit &&
        !(await hasReactiveConfiguration(checker, declaration, decorators))
      ) {
        return undefined;
      }
      const fragment = createFragment(declarationEvidence(declaration));
      if (isLit) {
        addFramework(fragment, 'lit', declaration);
      }

      for (const decorator of getDecorators(declaration)) {
        const call = decoratorCall(decorator);
        const kind = call
          ? await decoratorKind(checker, call, decorators)
          : undefined;
        if (kind !== 'customElement') {
          continue;
        }
        const tagName = call?.arguments[0];
        if (!tagName || !isStringLiteralLikeNode(tagName)) {
          continue;
        }
        addLitRegistration(fragment, declaration, tagName.text, decorator);
      }

      if (depth === 'full') {
        for (const member of declaration.members) {
          if (isPropertyDeclaration(member)) {
            await collectPropertyDecorators(
              checker,
              fragment,
              member,
              decorators,
              references
            );
          }
          if (!supplementary || isLit) {
            collectStaticProperties(fragment, member, references);
          }
        }

        if (supplementary && isLit) {
          assignedMaps(declaration, fragment, (target, member, options) =>
            collectPropertyMap(target, member, options, references)
          );
        }
      }
      return fragment;
    });

    for (const fragment of groups) {
      if (fragment) append(fragment);
    }

    const compiled = supplementary
      ? (
          await mapInBatches(nodes, 64, async (node, index) => {
            if (!node.calls.length) return [];
            const helpers = await verifiedHelpers(checker, sourceFiles[index]);
            const calls: CallExpression[] = [];
            for (const call of node.calls) {
              if (await verifiedCall(checker, call, helpers)) calls.push(call);
            }
            return calls;
          })
        ).flat()
      : nodes.flatMap((node) => node.calls.filter(isCompiledDecorateCall));
    const compiledGroups = await mapInBatches(compiled, 64, async (node) => {
      const local = new Map<string, MutableFragment>();
      await collectCompiledDecorator(
        checker,
        local,
        node,
        decorators,
        depth,
        references
      );
      return local;
    });

    for (const group of compiledGroups) {
      for (const fragment of group.values()) append(fragment);
    }

    function append(fragment: MutableFragment): void {
      const current = fragments.get(fragment.declaration.id);
      if (current) mergeFragment(current, fragment);
      else fragments.set(fragment.declaration.id, fragment);
    }

    if (references) {
      // The closed no-lib Program has no built-in declarations. A symbol at
      // this use therefore identifies a local binding or import.
      await mapInBatches(references, 64, async ({node, option}) => {
        if (await checker.getSymbolAtLocation(node)) {
          option.value = {kind: 'unresolved'};
        }
      });
    }

    return [...fragments.values()];
  }
}

export const litFrameworkStrategy: FrameworkStrategy =
  new LitFrameworkStrategy();

async function collectLitClassIdentities(
  checker: Checker,
  sourceFiles: readonly SourceFile[],
  local: boolean
): Promise<Set<number>> {
  const identities = new Set<number>();
  await mapInBatches(sourceFiles, 128, async (sourceFile) => {
    for (const statement of sourceFile.statements) {
      if (
        !isImportDeclaration(statement) ||
        !isStringLiteralLikeNode(statement.moduleSpecifier) ||
        !['lit', 'lit-element'].includes(statement.moduleSpecifier.text)
      ) {
        continue;
      }
      await addImportedIdentity(
        checker,
        statement,
        'LitElement',
        identities,
        local
      );
    }
  });

  return identities;
}

async function collectDecoratorIdentities(
  checker: Checker,
  sourceFiles: readonly SourceFile[],
  local: boolean
): Promise<DecoratorIdentity> {
  const identity: DecoratorIdentity = {
    customElement: new Set<number>(),
    property: new Set<number>(),
    state: new Set<number>(),
    local,
  };
  const supportedModules = decoratorModules;

  await mapInBatches(sourceFiles, 128, async (sourceFile) => {
    for (const statement of sourceFile.statements) {
      if (
        !isImportDeclaration(statement) ||
        !isStringLiteralLikeNode(statement.moduleSpecifier) ||
        !supportedModules.has(statement.moduleSpecifier.text)
      ) {
        continue;
      }
      for (const name of ['customElement', 'property', 'state'] as const) {
        await addImportedIdentity(
          checker,
          statement,
          name,
          identity[name],
          local
        );
      }
    }
  });

  return identity;
}

async function addImportedIdentity(
  checker: Checker,
  declaration: ImportDeclaration,
  importedName: string,
  target: Set<number>,
  local: boolean
): Promise<void> {
  const bindings = declaration.importClause?.namedBindings;
  if (!bindings || !isNamedImports(bindings)) {
    return;
  }
  for (const element of bindings.elements) {
    const imported = element.propertyName ?? element.name;
    if (imported.text !== importedName) {
      continue;
    }
    const aliased = local
      ? await checker.getSymbolAtLocation(element.name)
      : await referencedSymbol(checker, element.name);
    if (!aliased || (local && aliased.declarations.length !== 1)) continue;
    target.add(aliased.id);
  }
}

async function hasReactiveConfiguration(
  checker: Checker,
  declaration: ClassLikeDeclaration,
  decorators: DecoratorIdentity
): Promise<boolean> {
  for (const member of declaration.members) {
    if (
      (isPropertyDeclaration(member) || isGetAccessorDeclaration(member)) &&
      isStatic(member) &&
      isIdentifier(member.name) &&
      member.name.text === 'properties' &&
      (declaration.heritageClauses?.length ?? 0) > 0
    ) {
      return true;
    }
    if (!isPropertyDeclaration(member)) {
      continue;
    }
    for (const decorator of getDecorators(member)) {
      const call = decoratorCall(decorator);
      const kind = call
        ? await decoratorKind(checker, call, decorators)
        : undefined;
      if (kind === 'property' || kind === 'state') {
        return true;
      }
    }
  }
  return false;
}

async function collectPropertyDecorators(
  checker: Checker,
  fragment: MutableFragment,
  member: PropertyDeclaration,
  decorators: DecoratorIdentity,
  references?: OptionReference[]
): Promise<void> {
  if (!isIdentifier(member.name) && !isStringLiteralLikeNode(member.name)) {
    return;
  }
  for (const decorator of getDecorators(member)) {
    const call = decoratorCall(decorator);
    const kind = call
      ? await decoratorKind(checker, call, decorators)
      : undefined;
    if (kind !== 'property' && kind !== 'state') {
      continue;
    }
    addReactiveProperty(
      fragment,
      member.name.text,
      call?.arguments[0],
      decorator,
      'decorator',
      references,
      kind === 'state'
    );
  }
}

export function collectStaticProperties(
  fragment: MutableFragment,
  member: Node,
  references?: OptionReference[]
): void {
  if (
    (!isPropertyDeclaration(member) && !isGetAccessorDeclaration(member)) ||
    !isStatic(member) ||
    !isIdentifier(member.name) ||
    member.name.text !== 'properties'
  ) {
    return;
  }
  if (member.getSourceFile().isDeclarationFile) return;

  collectPropertyMap(
    fragment,
    member,
    getStaticPropertiesConfiguration(member),
    references
  );
}

export function collectPropertyMap(
  fragment: MutableFragment,
  member: Node,
  configuration: Node | undefined,
  references?: OptionReference[]
) {
  const writes = (fragment.configurationWrites ??= []);
  // Even an empty own map shadows the map copied by a later super spread.
  writes.push({kind: 'map'});
  const fileName = member.getSourceFile().fileName;
  if (!configuration || !isObjectLiteralExpression(configuration)) {
    const target = isPropertyDeclaration(member)
      ? (member.initializer ?? member)
      : member;
    writes.push({kind: 'unknown', fileName, range: sourceRange(target)});
    return;
  }

  for (const property of configuration.properties) {
    if (
      isSpreadAssignment(property) &&
      isPropertyAccessExpression(property.expression) &&
      property.expression.expression.kind === SyntaxKind.SuperKeyword &&
      property.expression.name.text === 'properties'
    ) {
      writes.push({kind: 'inherit'});
    } else {
      const key = isSpreadAssignment(property)
        ? undefined
        : literalKey(property.name);
      if (key === undefined) {
        const target = isSpreadAssignment(property) ? property : property.name;
        writes.push({kind: 'unknown', fileName, range: sourceRange(target)});
      } else {
        const value = isPropertyAssignment(property)
          ? property.initializer
          : property;
        addReactiveProperty(
          fragment,
          key,
          value,
          property,
          'static',
          references
        );
      }
    }
  }
}

function getStaticPropertiesConfiguration(
  member: PropertyDeclaration | GetAccessorDeclaration
) {
  if (isPropertyDeclaration(member)) {
    return member.initializer && isObjectLiteralExpression(member.initializer)
      ? member.initializer
      : undefined;
  }
  const statements = member.body?.statements;
  if (statements?.length !== 1) return undefined;
  const [statement] = statements;
  return isReturnStatement(statement) &&
    statement.expression &&
    isObjectLiteralExpression(statement.expression)
    ? statement.expression
    : undefined;
}

async function collectCompiledDecorator(
  checker: Checker,
  fragments: Map<string, MutableFragment>,
  call: CallExpression,
  decorators: DecoratorIdentity,
  depth: 'index' | 'full',
  references?: OptionReference[]
): Promise<void> {
  const decoratorList = call.arguments[0];
  const target = call.arguments[1];
  if (!decoratorList || !isArrayLiteralExpression(decoratorList) || !target) {
    return;
  }
  for (const entry of decoratorList.elements) {
    if (!isCallExpression(entry)) {
      continue;
    }
    const kind = await decoratorKind(checker, entry, decorators);
    if (kind === 'customElement') {
      const tagName = entry.arguments[0];
      const declaration = await resolveClassExpression(checker, target);
      if (!tagName || !isStringLiteralLikeNode(tagName) || !declaration) {
        continue;
      }
      const fragment = getOrCreateFragment(fragments, declaration);
      addLitRegistration(fragment, declaration, tagName.text, entry);
      addUnique(fragment.evidence, {
        kind: 'compiled-decorator',
        strategy: 'lit',
        fileName: call.getSourceFile().fileName,
        range: sourceRange(call),
      });
    } else if (depth === 'full' && (kind === 'property' || kind === 'state')) {
      const memberName = call.arguments[2];
      if (!memberName || !isStringLiteralLikeNode(memberName)) {
        continue;
      }
      const classExpression = isPropertyAccessExpression(target)
        ? target.expression
        : undefined;
      const declaration = classExpression
        ? await resolveClassExpression(checker, classExpression)
        : undefined;
      if (!declaration) {
        continue;
      }
      const fragment = getOrCreateFragment(fragments, declaration);
      addReactiveProperty(
        fragment,
        memberName.text,
        entry.arguments[0],
        entry,
        'compiled-decorator',
        references,
        kind === 'state'
      );
    }
  }
}

function addLitRegistration(
  fragment: MutableFragment,
  declaration: ClassLikeDeclaration,
  tagName: string,
  evidenceNode: Node
): void {
  const fileName = evidenceNode.getSourceFile().fileName;
  const range = sourceRange(evidenceNode);
  addUnique(fragment.registrations, {
    tagName,
    fileName,
    range,
    scope: 'global',
    strategy: 'lit',
  });
  addUnique(fragment.evidence, {
    kind: 'custom-element-decorator',
    strategy: 'lit',
    fileName,
    range,
  });
  if (!fragment.declaration.id) {
    fragment.declaration = declarationEvidence(declaration);
  }
}

async function decoratorKind(
  checker: Checker,
  call: CallExpression,
  decorators: DecoratorIdentity
): Promise<keyof DecoratorIdentity | undefined> {
  if (!isIdentifier(call.expression)) {
    return undefined;
  }
  const aliased = decorators.local
    ? await checker.getSymbolAtLocation(call.expression)
    : await referencedSymbol(checker, call.expression);
  if (!aliased) return undefined;
  for (const kind of ['customElement', 'property', 'state'] as const) {
    if (decorators[kind].has(aliased.id)) {
      return kind;
    }
  }
  return undefined;
}

function decoratorCall(decorator: Decorator): CallExpression | undefined {
  return isCallExpression(decorator.expression)
    ? decorator.expression
    : undefined;
}

function getDecorators(node: Node): readonly Decorator[] {
  if (!('modifiers' in node)) {
    return [];
  }
  const modifiers = node.modifiers;
  if (!modifiers || !Array.isArray(modifiers)) {
    return [];
  }
  return modifiers.filter(isDecorator);
}

function isCompiledDecorateCall(node: Node): node is CallExpression {
  return (
    isCallExpression(node) &&
    isIdentifier(node.expression) &&
    node.expression.text === '__decorate'
  );
}

export const decoratorModules = new Set([
  'lit/decorators',
  'lit/decorators.js',
  'lit-element',
  'lit-element/decorators',
  'lit-element/decorators.js',
]);
