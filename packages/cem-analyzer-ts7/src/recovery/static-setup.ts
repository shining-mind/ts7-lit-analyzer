import {
  isAssignmentOperator,
  isArrowFunction,
  isFunctionExpression,
  isArrayLiteralExpression,
  isObjectLiteralExpression,
  isNewExpression,
  isElementAccessExpression,
  isSpreadElement,
  isSpreadAssignment,
  isBinaryExpression,
  isCallExpression,
  isDeleteExpression,
  isIdentifier,
  isGetAccessorDeclaration,
  isMethodDeclaration,
  isPropertyDeclaration,
  isParenthesizedExpression,
  isPostfixUnaryExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isTaggedTemplateExpression,
  SyntaxKind,
  type Node,
} from 'typescript/ast';
import {
  isStatic,
  type ClassLikeDeclaration,
  type FrameworkStrategy,
} from '../strategies/abstract.js';
import {
  identityMember,
  literalKey,
  staticMember,
  type ClassSetup,
} from './bundled-class.js';

import type {InstalledHeritage} from './heritage.js';

export interface StaticSetup {
  source: ClassSetup;
  calls: ReadonlySet<string>;
}

/** Trace an access through wrappers such as a destructuring assignment.
 * The same target can be written by a class initializer or by a bundler. */
export function staticUse(
  member: Node
): 'read' | 'write' | 'invoke' | 'argument' {
  for (let value = member; value.parent; value = value.parent) {
    const parent = value.parent;
    if (isBinaryExpression(parent)) {
      return parent.left === value &&
        isAssignmentOperator(parent.operatorToken.kind)
        ? 'write'
        : 'read';
    }
    if (isPrefixUnaryExpression(parent)) {
      return parent.operator === SyntaxKind.PlusPlusToken ||
        parent.operator === SyntaxKind.MinusMinusToken
        ? 'write'
        : 'read';
    }
    if (isPostfixUnaryExpression(parent) || isDeleteExpression(parent)) {
      return 'write';
    }
    if (isCallExpression(parent) || isNewExpression(parent)) {
      return parent.expression === value ? 'invoke' : 'argument';
    }
    if (isTaggedTemplateExpression(parent)) {
      return parent.tag === value ? 'invoke' : 'argument';
    }
    if (
      isPropertyAccessExpression(parent) ||
      isElementAccessExpression(parent)
    ) {
      if (parent.expression !== value) {
        return 'read';
      }
      continue;
    }
    if (
      !isParenthesizedExpression(parent) &&
      !isArrayLiteralExpression(parent) &&
      !isObjectLiteralExpression(parent) &&
      !isPropertyAssignment(parent) &&
      !isSpreadElement(parent) &&
      !isSpreadAssignment(parent)
    ) {
      break;
    }
  }
  return 'read';
}

/** Creating a function does not execute its body. The caller checks the
 * body if a static initializer invokes that method. An IIFE is a call. */
export function deferredFunction(node: Node): boolean {
  while (isParenthesizedExpression(node)) node = node.expression;
  return isFunctionExpression(node) || isArrowFunction(node);
}

/** Only follow uses of the constructor, its alias and the declared parent.
 * Local data, including the body of an unrelated callback, does not
 * determine the identity of a component or its reactive configuration. */
export function staticSetup(
  setup: ClassSetup,
  strategies: readonly FrameworkStrategy[]
): StaticSetup | undefined {
  const {node, writes} = setup;
  const heritage = node.heritageClauses?.find(
    (entry) => entry.token === SyntaxKind.ExtendsKeyword
  )?.types[0];
  const parent =
    heritage && 'expression' in heritage ? heritage.expression : undefined;
  const input =
    parent && isCallExpression(parent) ? parent.arguments[0] : parent;
  const base = input && isIdentifier(input) ? input.text : undefined;
  const calls = new Set<string>();

  function affectsClass(current: Node): boolean {
    if (!isIdentifier(current)) {
      return !!current.forEachChild(affectsClass);
    }
    const name = current.text;
    if (name !== base && name !== setup.name && name !== setup.temporary) {
      return false;
    }
    const member = current.parent;
    if (
      (isPropertyAccessExpression(member) || isPropertyAssignment(member)) &&
      member.name === current
    ) {
      return false;
    }
    const access = staticMember(member);
    if (!access || access.receiver !== current || identityMember(access.key)) {
      return true;
    }

    const use = staticUse(member);
    if (use === 'read') {
      return false;
    }
    if (
      use === 'write' ||
      strategies.some((strategy) => strategy.staticConfiguration?.(access.key))
    ) {
      return true;
    }
    if (use === 'invoke') {
      if (name !== base) {
        return true;
      }
      calls.add(access.key);
    }
    return false;
  }

  for (const {name, temporary, value} of writes) {
    for (const strategy of strategies) {
      const configuration = strategy.staticConfiguration?.(name);
      if (configuration === 'unsupported' || (configuration && temporary)) {
        return;
      }
    }
    if (!deferredFunction(value) && affectsClass(value)) {
      return;
    }
  }
  return {source: setup, calls};
}

export interface StaticOwner {
  node: ClassLikeDeclaration;
  setup: StaticSetup | undefined;
}

/** Check a call against the first visible definition along its installed
 * heritage. An unresolved utility is never evidence for a binding. */
export function checkStaticCalls(
  owners: ReadonlyMap<string, StaticOwner>,
  ancestors: InstalledHeritage,
  strategies: readonly FrameworkStrategy[],
  rejected: Set<string>
) {
  for (const [id, {setup}] of owners) {
    if (!setup?.calls.size) continue;
    const pending = new Set(setup.calls);
    for (const {target} of ancestors.chain(id)) {
      if (!target) break;
      const owner = owners.get(target);
      if (!owner) break;
      const {node, setup: parent} = owner;
      const name = parent?.source.name ?? node.name?.text;
      const temporary = parent?.source.temporary;
      function changesReceiver(current: Node): boolean {
        if (
          current.kind !== SyntaxKind.ThisKeyword &&
          !(
            isIdentifier(current) &&
            (current.text === name || current.text === temporary)
          )
        ) {
          return !!current.forEachChild(changesReceiver);
        }
        const access = staticMember(current.parent);
        if (!access || access.receiver !== current) return true;
        return (
          (identityMember(access.key) ||
            strategies.some((strategy) =>
              strategy.staticConfiguration?.(access.key)
            )) &&
          staticUse(current.parent) !== 'read'
        );
      }
      const defined = new Set<string>();
      function inspect(key: string | undefined, value: Node | undefined) {
        if (key === undefined || !pending.has(key)) return;
        defined.add(key);
        if (value && changesReceiver(value)) rejected.add(id);
      }
      for (const member of node.members) {
        if (
          (isMethodDeclaration(member) ||
            isGetAccessorDeclaration(member) ||
            isPropertyDeclaration(member)) &&
          isStatic(member)
        ) {
          inspect(
            literalKey(member.name),
            isPropertyDeclaration(member) ? member.initializer : member.body
          );
        }
      }
      for (const write of parent?.source.writes ?? [])
        inspect(write.name, write.value);
      for (const key of defined) pending.delete(key);
      if (!pending.size || rejected.has(id)) break;
    }
  }
}
