import {createHash} from 'node:crypto';
import {
  installedClassName,
  identityMember,
  literalKey,
  staticMember,
} from '../recovery/bundled-class.js';
import {deferredFunction, staticUse} from '../recovery/static-setup.js';
import type {Checker} from 'typescript/async';
import {
  isIdentifier,
  isVariableStatement,
  isImportDeclaration,
  isNamedImports,
  isStringLiteralLikeNode,
  isClassStaticBlockDeclaration,
  isPropertyDeclaration,
  isMethodDeclaration,
  isGetAccessorDeclaration,
  isSetAccessorDeclaration,
  isArrayLiteralExpression,
  isExpressionStatement,
  isPropertyAccessExpression,
  isElementAccessExpression,
  isBinaryExpression,
  SyntaxKind,
  type SourceFile,
  type Node,
  type CallExpression,
  type Expression,
} from 'typescript/ast';
import {
  perChecker,
  isStatic,
  type ClassLikeDeclaration,
  type FrameworkStrategyContext,
  type MutableFragment,
} from './abstract.js';

// Only the standard TypeScript legacy helper body is recognized inline.
const helperDigest =
  'ac6f7f6d77b839af96a0a8086f3bb316dc9c4a57c587401e10d33909f18aeef0';

function isLegacyHelper(node: Node, file: SourceFile) {
  const normalized = node.getText(file).replace(/\s/g, '');
  return createHash('sha256').update(normalized).digest('hex') === helperDigest;
}

// The OXC ESM helper has the standard decorator body and a single default
// export. Preserve token boundaries and newlines when ignoring bundle banners.
function isBundledHelper(body: string) {
  const normalized = body
    .split(/\r\n?|\n|\u2028|\u2029/)
    .map((line) => line.trim())
    .filter((line) => line && !/^\/\/#(?:end)?region(?: |$)/.test(line))
    .join('\n');
  return (
    createHash('sha256').update(normalized).digest('hex') ===
    'efafcc47fec0721a2067650e0bae07793b267e5ad0aa44af8565a27b39098ad7'
  );
}

function helperReceiver(call: CallExpression) {
  const [list, receiver] = call.arguments;
  if (!list || !isArrayLiteralExpression(list) || !receiver) {
    return false;
  }
  if (isIdentifier(receiver)) {
    return call.arguments.length === 2;
  }
  return (
    isPropertyAccessExpression(receiver) &&
    receiver.name.text === 'prototype' &&
    isIdentifier(receiver.expression)
  );
}

export async function verifiedHelpers(
  checker: Checker,
  file: SourceFile,
  calls: readonly CallExpression[],
  read?: FrameworkStrategyContext['readSupplement']
) {
  // Bundlers choose chunk names. Only inspect imports used as possible
  // decorator helpers, then verify the module body and the actual symbol.
  const candidates = new Set<string>();
  for (const call of calls) {
    if (isIdentifier(call.expression) && helperReceiver(call)) {
      candidates.add(call.expression.text);
    }
  }
  const ids = new Set<number>();
  if (!candidates.size) {
    return ids;
  }
  for (const statement of file.statements) {
    if (isVariableStatement(statement)) {
      for (const variable of statement.declarationList.declarations) {
        if (
          isIdentifier(variable.name) &&
          variable.name.text === '__decorate' &&
          variable.initializer &&
          isLegacyHelper(variable.initializer, file)
        ) {
          const symbol = await checker.getSymbolAtLocation(variable.name);
          if (symbol?.declarations.length === 1) ids.add(symbol.id);
        }
      }
    }
    if (
      !isImportDeclaration(statement) ||
      !isStringLiteralLikeNode(statement.moduleSpecifier)
    )
      continue;
    const specifier = statement.moduleSpecifier.text;
    const binding = statement.importClause?.name;
    if (binding && read && candidates.has(binding.text)) {
      const body = read(file.fileName, specifier);
      if (body && isBundledHelper(body)) {
        const symbol = await checker.getSymbolAtLocation(binding);
        if (symbol?.declarations.length === 1) ids.add(symbol.id);
      }
    }

    if (specifier === 'tslib') {
      const names = statement.importClause?.namedBindings;
      if (names && isNamedImports(names))
        for (const item of names.elements) {
          if ((item.propertyName ?? item.name).text !== '__decorate') continue;
          const symbol = await checker.getSymbolAtLocation(item.name);
          if (symbol?.declarations.length === 1) ids.add(symbol.id);
        }
    }
  }
  return ids;
}

// Identity validation and collection inspect the same local decorator.
// Keep the original symbol, including aliases, within its checker.
export const localDecoratorSymbol = perChecker((checker, node: Expression) =>
  checker.getSymbolAtLocation(node)
);

export async function verifiedCall(
  checker: Checker,
  call: CallExpression,
  ids: Set<number>
) {
  if (!ids.size || !isIdentifier(call.expression) || !helperReceiver(call)) {
    return false;
  }
  const symbol = await checker.getSymbolAtLocation(call.expression);
  return !!symbol && ids.has(symbol.id);
}

export function litStaticConfiguration(name: string) {
  if (name === 'properties') {
    return 'direct' as const;
  }
  // The legacy decorator calls createProperty on the receiver's
  // constructor. Finalization builds the attribute map from these entries.
  if (
    name === 'createProperty' ||
    name === 'elementProperties' ||
    name === 'finalize' ||
    name === 'finalized'
  ) {
    return 'unsupported' as const;
  }
  return undefined;
}

export function assignedMaps(
  node: ClassLikeDeclaration,
  fragment: MutableFragment,
  collect: (fragment: MutableFragment, node: Node, options: Node) => void
) {
  const name = installedClassName(node)?.text;
  // Inspect use sites of the map and its fields. Static blocks and field
  // initializers can both hide writes. A read alone does not configure Lit.
  function unverifiedWrite(current: Node): boolean {
    if (
      isPropertyAccessExpression(current) ||
      isElementAccessExpression(current)
    ) {
      const receiver = current.expression;
      if (
        receiver.kind === SyntaxKind.ThisKeyword ||
        (isIdentifier(receiver) && receiver.text === name)
      ) {
        const key = staticMember(current)?.key;
        if (
          (key === undefined ||
            identityMember(key) ||
            litStaticConfiguration(key)) &&
          staticUse(current) !== 'read'
        ) {
          return true;
        }
      }
    }
    return !!current.forEachChild(unverifiedWrite);
  }

  function read(statement: Node, local: boolean) {
    if (!isExpressionStatement(statement)) return;
    const expr = statement.expression;
    if (
      !isBinaryExpression(expr) ||
      expr.operatorToken.kind !== SyntaxKind.EqualsToken
    ) {
      return;
    }
    const member = staticMember(expr.left);
    if (member?.key !== 'properties') {
      return;
    }
    const {receiver} = member;
    if (
      local
        ? receiver.kind === SyntaxKind.ThisKeyword
        : isIdentifier(receiver) && receiver.text === name
    ) {
      collect(fragment, expr, expr.right);
      return expr.right;
    }
    return;
  }
  for (const member of node.members) {
    if (isClassStaticBlockDeclaration(member)) {
      for (const stmt of member.body.statements) {
        if (unverifiedWrite(read(stmt, true) ?? stmt)) {
          return false;
        }
      }
    } else if (
      (isPropertyDeclaration(member) ||
        isGetAccessorDeclaration(member) ||
        isSetAccessorDeclaration(member) ||
        isMethodDeclaration(member)) &&
      isStatic(member)
    ) {
      const key = literalKey(member.name);
      if (key !== undefined && litStaticConfiguration(key) === 'unsupported') {
        return false;
      }
      if (
        isPropertyDeclaration(member) &&
        member.initializer &&
        !deferredFunction(member.initializer) &&
        unverifiedWrite(member.initializer)
      ) {
        return false;
      }
    }
  }

  for (const stmt of node.getSourceFile().statements)
    if (stmt.end > node.end) read(stmt, false);
  return true;
}
