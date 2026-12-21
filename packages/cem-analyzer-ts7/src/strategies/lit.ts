import {
  assignedMaps,
  litStaticConfiguration,
  localDecoratorSymbol,
  verifiedCall,
  verifiedHelpers,
} from './lit-supplement.js';
import type {Checker} from 'typescript/async';
import {
  classReplacements,
  installedClassName,
  literalKey,
  staticMember,
} from '../recovery/bundled-class.js';
import {installedHeritage} from '../recovery/heritage.js';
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
  frameworkNodes,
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
import {addReactiveProperty, type OptionReference} from './lit-options.js';

interface DecoratorIdentity {
  bindings?: FrameworkStrategyContext['bindings'];
  customElement: Set<number>;
  property: Set<number>;
  state: Set<number>;
  local: boolean;
}

export class LitFrameworkStrategy implements FrameworkStrategy {
  readonly name = 'lit';

  isCandidateCall(call: CallExpression) {
    return (
      isIdentifier(call.expression) && call.expression.text === '__decorate'
    );
  }

  readonly staticConfiguration = litStaticConfiguration;

  mayConfigureMembers(source: SourceFile) {
    // An unregistered base in this file can configure a registered child.
    // Decorator identities and compiler targets still require the checker.
    const {classes, calls} = frameworkNodes(source);
    return (
      classes.some((owner) =>
        owner.members.some(
          (member) =>
            staticProperties(member) ||
            (isPropertyDeclaration(member) &&
              getDecorators(member).some(decoratorCall))
        )
      ) ||
      calls.some((call) => {
        if (!this.isCandidateCall(call)) return false;
        const [list] = call.arguments;
        return (
          !!list &&
          isArrayLiteralExpression(list) &&
          list.elements.some(isCallExpression) &&
          !!compiledMember(call)
        );
      })
    );
  }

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
      supplementary,
      context.bindings
    );
    const decorators = await collectDecoratorIdentities(
      checker,
      sourceFiles,
      supplementary,
      context.bindings
    );
    const fragments = new Map<string, MutableFragment>();

    const references: OptionReference[] | undefined = supplementary
      ? []
      : undefined;
    const nodes = strategyNodes(context);
    const classes = nodes.flatMap((node) => node.classes);
    const ancestors = supplementary
      ? (context.installedHeritage ?? (await installedHeritage(context)))
      : undefined;
    const groups = await mapInBatches(classes, 128, async (declaration) => {
      const instanceType = supplementary
        ? undefined
        : await frameworkInstanceType(checker, declaration);
      const isLit = ancestors
        ? ancestors
            .chain(declarationEvidence(declaration, true).id)
            .some(({symbol}) => litClasses.has(symbol))
        : instanceType !== undefined &&
          (await inheritsFrom(
            checker,
            instanceType,
            (symbol) =>
              litClasses.has(symbol.id) ||
              context.bindings?.matches('LitElement', symbol) === true
          ));
      if (
        !isLit &&
        !(await hasReactiveConfiguration(checker, declaration, decorators))
      ) {
        return undefined;
      }
      const fragment = createFragment(
        declarationEvidence(declaration, supplementary)
      );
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
          if (!supplementary) {
            collectStaticProperties(fragment, member);
          }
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
            if (!node.calls.length && !node.classes.length) return [];
            const helpers = await verifiedHelpers(
              checker,
              sourceFiles[index],
              node.calls,
              context.readSupplement
            );
            const calls: CallExpression[] = [];
            const unknownReceivers = new Set<string>();
            for (const call of node.calls) {
              if (await verifiedCall(checker, call, helpers)) {
                calls.push(call);
                continue;
              }
              const receiver = call.arguments[1];
              const list = call.arguments[0];
              if (
                !receiver ||
                !isPropertyAccessExpression(receiver) ||
                receiver.name.text !== 'prototype' ||
                !isIdentifier(receiver.expression) ||
                !list ||
                !isArrayLiteralExpression(list)
              )
                continue;
              const id =
                sourceFiles[index].fileName + '#' + receiver.expression.text;
              if (!list.elements.length || !call.arguments[2])
                context.rejectSupplement?.(id, 'identity');
              else unknownReceivers.add(receiver.expression.text);
              for (const entry of list.elements) {
                if (!isCallExpression(entry)) continue;
                const kind = await decoratorKind(checker, entry, decorators);
                if (kind === 'property' || kind === 'state') {
                  context.rejectSupplement?.(
                    sourceFiles[index].fileName +
                      '#' +
                      receiver.expression.text,
                    'incomplete'
                  );
                  break;
                }
              }
            }
            // An unrecognized helper can replace the prototype's constructor
            // before a known decorator runs. Do not mix their evidence.
            for (const call of calls) {
              const receiver = call.arguments[1];
              if (
                receiver &&
                isPropertyAccessExpression(receiver) &&
                isIdentifier(receiver.expression) &&
                unknownReceivers.has(receiver.expression.text)
              ) {
                context.rejectSupplement?.(
                  sourceFiles[index].fileName + '#' + receiver.expression.text,
                  'identity'
                );
              }
            }
            const replacements = classReplacements(sourceFiles[index]);
            for (const cls of node.classes) {
              const binding = installedClassName(cls);
              if (!binding) continue;
              const replacement = replacements.get(binding.text);
              if (replacement === undefined) continue;
              if (replacement === null || replacement.pos < cls.end) {
                context.rejectSupplement?.(
                  declarationEvidence(cls, true).id,
                  'identity'
                );
                continue;
              }
              const list = replacement.arguments[0];
              const decorator =
                list &&
                isArrayLiteralExpression(list) &&
                list.elements.length === 1
                  ? list.elements[0]
                  : undefined;
              if (
                !calls.includes(replacement) ||
                !decorator ||
                !isCallExpression(decorator) ||
                (await decoratorKind(checker, decorator, decorators)) !==
                  'customElement'
              ) {
                context.rejectSupplement?.(
                  declarationEvidence(cls, true).id,
                  'identity'
                );
              }
            }
            return calls;
          })
        ).flat()
      : nodes.flatMap((node) => node.calls.filter(this.isCandidateCall));
    const compiledGroups = await mapInBatches(compiled, 64, async (node) => {
      const local = new Map<string, MutableFragment>();
      await collectCompiledDecorator(
        checker,
        local,
        node,
        decorators,
        depth,
        supplementary,
        references
      );
      if (context.registrationTarget) {
        for (const fragment of local.values()) {
          context.registrationTarget(
            fragment.declaration.fileName,
            node.getSourceFile().fileName
          );
        }
      }
      return local;
    });

    for (const group of compiledGroups) {
      for (const fragment of group.values()) append(fragment);
    }

    if (ancestors && depth === 'full') {
      // Only a verified property decorator or a known reactive base can
      // establish a Lit map. A customElement registration alone cannot.
      const reactive = new Set<string>();
      for (const {id, owner: declaration, parent} of ancestors.baseFirst) {
        const decorated = fragments
          .get(id)
          ?.configurationWrites?.some((write) => write.kind === 'member');
        const inherited =
          parent &&
          (litClasses.has(parent.symbol) ||
            (parent.target !== undefined && reactive.has(parent.target)));
        if (!decorated && !inherited) continue;
        const fragment = getOrCreateFragment(fragments, declaration, true);
        for (const member of declaration.members) {
          collectStaticProperties(fragment, member, references);
        }
        const verified = assignedMaps(
          declaration,
          fragment,
          (target, member, options) =>
            collectPropertyMap(target, member, options, references)
        );
        if (!verified) context.rejectSupplement?.(id, 'identity');
        else if (context.canInheritSupplement?.(id) !== false) reactive.add(id);
      }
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
  local: boolean,
  witnesses?: FrameworkStrategyContext['bindings']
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
        local,
        witnesses
      );
    }
  });

  return identities;
}

async function collectDecoratorIdentities(
  checker: Checker,
  sourceFiles: readonly SourceFile[],
  local: boolean,
  witnesses?: FrameworkStrategyContext['bindings']
): Promise<DecoratorIdentity> {
  const identity: DecoratorIdentity = {
    customElement: new Set<number>(),
    property: new Set<number>(),
    state: new Set<number>(),
    local,
    bindings: witnesses,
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
          local,
          witnesses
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
  local: boolean,
  witnesses?: FrameworkStrategyContext['bindings']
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
    witnesses?.provide(
      declaration.getSourceFile().fileName,
      importedName,
      aliased
    );
  }
}

function staticProperties(member: Node) {
  if (
    (isPropertyDeclaration(member) || isGetAccessorDeclaration(member)) &&
    isStatic(member) &&
    literalKey(member.name) === 'properties'
  )
    return member;
  return undefined;
}

async function hasReactiveConfiguration(
  checker: Checker,
  declaration: ClassLikeDeclaration,
  decorators: DecoratorIdentity
): Promise<boolean> {
  for (const member of declaration.members) {
    if (
      staticProperties(member) &&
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
  const declaration = staticProperties(member);
  if (!declaration || declaration.getSourceFile().isDeclarationFile) return;

  collectPropertyMap(
    fragment,
    declaration,
    getStaticPropertiesConfiguration(declaration),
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
    const spread = isSpreadAssignment(property)
      ? staticMember(property.expression)
      : undefined;
    if (
      spread?.receiver.kind === SyntaxKind.SuperKeyword &&
      spread.key === 'properties'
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

function compiledMember(call: CallExpression) {
  const [, target, name] = call.arguments;
  if (
    target &&
    isPropertyAccessExpression(target) &&
    name &&
    isStringLiteralLikeNode(name)
  )
    return {owner: target.expression, name: name.text};
  return undefined;
}

async function collectCompiledDecorator(
  checker: Checker,
  fragments: Map<string, MutableFragment>,
  call: CallExpression,
  decorators: DecoratorIdentity,
  depth: 'index' | 'full',
  supplementary: boolean,
  references?: OptionReference[]
): Promise<void> {
  const decoratorList = call.arguments[0];
  const target = call.arguments[1];
  if (!decoratorList || !isArrayLiteralExpression(decoratorList) || !target) {
    return;
  }
  // The legacy decorator helper invokes the last decorator first.
  for (let i = decoratorList.elements.length - 1; i >= 0; i--) {
    const entry = decoratorList.elements[i];
    if (!isCallExpression(entry)) {
      continue;
    }
    const kind = await decoratorKind(checker, entry, decorators);
    if (kind === 'customElement') {
      const tagName = entry.arguments[0];
      const declaration = await resolveClassExpression(
        checker,
        target,
        supplementary
      );
      if (!tagName || !isStringLiteralLikeNode(tagName) || !declaration) {
        continue;
      }
      const fragment = getOrCreateFragment(
        fragments,
        declaration,
        supplementary
      );
      addLitRegistration(fragment, declaration, tagName.text, entry);
      addUnique(fragment.evidence, {
        kind: 'compiled-decorator',
        strategy: 'lit',
        fileName: call.getSourceFile().fileName,
        range: sourceRange(call),
      });
    } else if (depth === 'full' && (kind === 'property' || kind === 'state')) {
      const member = compiledMember(call);
      if (!member) continue;
      const declaration = await resolveClassExpression(
        checker,
        member.owner,
        supplementary
      );
      if (!declaration) {
        continue;
      }
      const fragment = getOrCreateFragment(
        fragments,
        declaration,
        supplementary
      );
      addReactiveProperty(
        fragment,
        member.name,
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
    ? await localDecoratorSymbol(checker, call.expression)
    : await referencedSymbol(checker, call.expression);
  if (!aliased) return undefined;
  for (const kind of ['customElement', 'property', 'state'] as const) {
    if (
      decorators[kind].has(aliased.id) ||
      decorators.bindings?.matches(kind, aliased)
    ) {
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

export const decoratorModules = new Set([
  'lit/decorators',
  'lit/decorators.js',
  'lit-element',
  'lit-element/decorators',
  'lit-element/decorators.js',
]);
