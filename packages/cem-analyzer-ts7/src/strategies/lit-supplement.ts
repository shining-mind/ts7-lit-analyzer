import {createHash} from 'node:crypto';
import type {Checker} from 'typescript/async';
import {
  isIdentifier,
  isVariableStatement,
  isImportDeclaration,
  isNamedImports,
  isStringLiteralLikeNode,
  isClassStaticBlockDeclaration,
  isExpressionStatement,
  isPropertyAccessExpression,
  isBinaryExpression,
  SyntaxKind,
  type SourceFile,
  type Node,
  type CallExpression,
} from 'typescript/ast';
import {
  resolveClassExpression,
  type ClassLikeDeclaration,
  type MutableFragment,
} from './abstract.js';

// Only the standard TypeScript legacy helper body is recognized inline.
const helperDigest =
  'ac6f7f6d77b839af96a0a8086f3bb316dc9c4a57c587401e10d33909f18aeef0';

function isLegacyHelper(node: Node, file: SourceFile) {
  const normalized = node.getText(file).replace(/\s/g, '');
  return createHash('sha256').update(normalized).digest('hex') === helperDigest;
}

export async function verifiedHelpers(checker: Checker, file: SourceFile) {
  const ids = new Set<number>();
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
      isImportDeclaration(statement) &&
      isStringLiteralLikeNode(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === 'tslib'
    ) {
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

export async function verifiedCall(
  checker: Checker,
  call: CallExpression,
  ids: Set<number>
) {
  if (!isIdentifier(call.expression) || !ids.size) return false;
  const symbol = await checker.getSymbolAtLocation(call.expression);
  const receiver = call.arguments[1];
  if (!symbol || !ids.has(symbol.id) || !receiver) return false;
  if (isIdentifier(receiver)) return call.arguments.length === 2;
  return (
    isPropertyAccessExpression(receiver) &&
    receiver.name.text === 'prototype' &&
    isIdentifier(receiver.expression)
  );
}

export async function importedBase(
  checker: Checker,
  node: ClassLikeDeclaration,
  ids: Set<number>
) {
  const seen = new Set<number>();
  let current: ClassLikeDeclaration | undefined = node;
  while (current) {
    const clause = current.heritageClauses?.find(
      (c) => c.token === SyntaxKind.ExtendsKeyword
    )?.types[0];
    const base =
      clause && 'expression' in clause ? clause.expression : undefined;
    if (!base || !isIdentifier(base)) return false;
    const symbol = await checker.getSymbolAtLocation(base);
    if (!symbol || seen.has(symbol.id)) return false;
    if (ids.has(symbol.id)) return true;
    seen.add(symbol.id);
    current = await resolveClassExpression(checker, base);
  }
  return false;
}

export function assignedMaps(
  node: ClassLikeDeclaration,
  fragment: MutableFragment,
  collect: (fragment: MutableFragment, node: Node, options: Node) => void
) {
  function read(statement: Node, local: boolean) {
    if (!isExpressionStatement(statement)) return;
    const expr = statement.expression;
    if (
      !isBinaryExpression(expr) ||
      expr.operatorToken.kind !== SyntaxKind.EqualsToken ||
      !isPropertyAccessExpression(expr.left) ||
      expr.left.name.text !== 'properties'
    )
      return;
    const receiver = expr.left.expression;
    if (
      local
        ? receiver.kind === SyntaxKind.ThisKeyword
        : isIdentifier(receiver) && receiver.text === node.name?.text
    )
      collect(fragment, expr, expr.right);
  }
  for (const member of node.members)
    if (isClassStaticBlockDeclaration(member))
      for (const stmt of member.body.statements) read(stmt, true);
  for (const stmt of node.getSourceFile().statements)
    if (stmt.end > node.end) read(stmt, false);
}
