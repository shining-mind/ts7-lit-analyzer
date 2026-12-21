import {
  isAssignmentOperator,
  isArrayLiteralExpression,
  isExpressionWithTypeArguments,
  isBinaryExpression,
  isCallExpression,
  isClassExpression,
  isComputedPropertyName,
  isExpressionStatement,
  isExportSpecifier,
  isElementAccessExpression,
  isStringLiteralLikeNode,
  isIdentifier,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isVariableStatement,
  isVariableDeclaration,
  SyntaxKind,
  type CallExpression,
  type Expression,
  type ClassDeclaration,
  type ClassExpression,
  type Node,
  type VariableDeclaration,
  type SourceFile,
} from 'typescript/ast';

const initializers = new WeakMap<VariableDeclaration, ClassSetup | null>();

/** Only the direct assignment hands the class back to its own binding.
 * The framework strategy must still verify the helper and its decorator. */
function directReplacement(node: Node, name: string, file: SourceFile) {
  if (
    !isBinaryExpression(node) ||
    node.operatorToken.kind !== SyntaxKind.EqualsToken ||
    !isExpressionStatement(node.parent) ||
    node.parent.parent !== file ||
    !isCallExpression(node.right) ||
    node.right.arguments.length !== 2 ||
    !isIdentifier(node.right.arguments[1]) ||
    node.right.arguments[1].text !== name
  )
    return;
  let left = node.left;
  while (isParenthesizedExpression(left)) left = left.expression;
  if (isIdentifier(left) && left.text === name) return node.right;
  return;
}

/** A single direct class assignment is a candidate for framework verification.
 * Null marks a changed binding or prototype that cannot be trusted. */
export function classReplacements(file: SourceFile) {
  const writes = new Map<string, CallExpression | null>();
  function visit(node: Node): void {
    if (
      isBinaryExpression(node) &&
      isAssignmentOperator(node.operatorToken.kind)
    ) {
      let target = node.left;
      while (isParenthesizedExpression(target)) target = target.expression;
      if (isIdentifier(target)) {
        const name = target.text;
        writes.set(
          name,
          writes.has(name)
            ? null
            : (directReplacement(node, name, file) ?? null)
        );
      } else {
        const path: (string | undefined)[] = [];
        while (
          isPropertyAccessExpression(target) ||
          isElementAccessExpression(target)
        ) {
          if (isPropertyAccessExpression(target)) {
            path.push(target.name.text);
          } else {
            const key = target.argumentExpression;
            path.push(isStringLiteralLikeNode(key) ? key.text : undefined);
          }
          target = target.expression;
        }

        // Legacy property decorators register on receiver.constructor.
        if (
          isIdentifier(target) &&
          path.length &&
          (path.at(-1) === 'prototype' || path.at(-1) === undefined) &&
          (path.length === 1 ||
            (path.length === 2 &&
              (path[0] === 'constructor' || path[0] === undefined)))
        ) {
          writes.set(target.text, null);
        }
      }
    }
    node.forEachChild(visit);
  }
  visit(file);
  return writes;
}

/** Only a verified top-level initializer can name an anonymous class in
 * the isolated installed program. Names in the consumer stay unchanged. */
export function installedClassName(node: ClassDeclaration | ClassExpression) {
  if (node.name) return node.name;
  const variable = node.parent;
  if (
    variable &&
    isVariableDeclaration(variable) &&
    isIdentifier(variable.name) &&
    bundledClass(variable) === node
  )
    return variable.name;
  return undefined;
}

export interface ClassSetup {
  node: ClassExpression;
  name: string;
  temporary: string | undefined;
  writes: StaticWrite[];
}

interface StaticWrite {
  name: string;
  value: Expression;
  temporary: boolean;
}

export function literalKey(node: Node): string | undefined {
  if (isIdentifier(node) || isStringLiteralLikeNode(node)) return node.text;
  if (
    isComputedPropertyName(node) &&
    isStringLiteralLikeNode(node.expression)
  ) {
    return node.expression.text;
  }
  return undefined;
}

/** Dot access and a literal bracket key identify the same static member. */
export function staticMember(node: Node) {
  if (isPropertyAccessExpression(node)) {
    return {receiver: node.expression, key: node.name.text};
  }
  if (
    isElementAccessExpression(node) &&
    isStringLiteralLikeNode(node.argumentExpression)
  ) {
    return {receiver: node.expression, key: node.argumentExpression.text};
  }
  return undefined;
}

export function identityMember(key: string) {
  return key === 'prototype' || key === 'constructor' || key === '__proto__';
}

/** Match a direct variable initializer or a named class stored and
 * returned through one private temporary. */
export function bundledSetup(variable: VariableDeclaration) {
  const cached = initializers.get(variable);
  if (cached !== undefined) {
    return cached ?? undefined;
  }
  const result = match(variable);
  initializers.set(variable, result ?? null);
  return result;
}

export function bundledClass(variable: VariableDeclaration) {
  return bundledSetup(variable)?.node;
}

function match(variable: VariableDeclaration): ClassSetup | undefined {
  const {name, initializer} = variable;
  if (
    !isIdentifier(name) ||
    !initializer ||
    (!isClassExpression(initializer) && !isParenthesizedExpression(initializer))
  ) {
    return;
  }

  const binding = name.text;
  const allowed = new Set<Node>();
  const writes: StaticWrite[] = [];
  let temporary: string | undefined;
  let cls: ClassExpression;

  // Separate the places where the bundler stores a class from the effects
  // of the assigned expressions. The latter are checked by staticSetup.
  function record(write: Node, receiver: string) {
    if (
      !isBinaryExpression(write) ||
      write.operatorToken.kind !== SyntaxKind.EqualsToken
    ) {
      return false;
    }
    const target = staticMember(write.left);
    if (
      !target ||
      !isIdentifier(target.receiver) ||
      target.receiver.text !== receiver
    ) {
      return false;
    }
    if (identityMember(target.key)) {
      return false;
    }
    allowed.add(write.left);
    allowed.add(write.right);
    writes.push({
      name: target.key,
      value: write.right,
      temporary: receiver !== binding,
    });
    return true;
  }

  if (isClassExpression(initializer)) {
    if (initializer.name && initializer.name.text !== binding) {
      return;
    }
    cls = initializer;
  } else {
    const sequence = initializer.expression;
    if (
      !isBinaryExpression(sequence) ||
      sequence.operatorToken.kind !== SyntaxKind.CommaToken ||
      !isIdentifier(sequence.right) ||
      sequence.right.text === binding
    ) {
      return;
    }
    temporary = sequence.right.text;
    allowed.add(sequence.right);
    let first = sequence.left;
    while (
      isBinaryExpression(first) &&
      first.operatorToken.kind === SyntaxKind.CommaToken
    ) {
      if (!record(first.right, temporary)) {
        return;
      }
      first = first.left;
    }
    if (
      !isBinaryExpression(first) ||
      first.operatorToken.kind !== SyntaxKind.EqualsToken ||
      !isIdentifier(first.left) ||
      first.left.text !== temporary ||
      !isClassExpression(first.right) ||
      first.right.name?.text !== binding
    ) {
      return;
    }
    allowed.add(first.left);
    cls = first.right;
  }

  // An anonymous initializer can have a separate alias for static setup.
  // A sequence's temporary must never escape the sequence.
  for (const statement of variable.getSourceFile().statements) {
    if (statement.pos < variable.end || !isExpressionStatement(statement)) {
      continue;
    }
    const write = statement.expression;
    if (
      !isBinaryExpression(write) ||
      write.operatorToken.kind !== SyntaxKind.EqualsToken
    ) {
      continue;
    }
    if (
      !temporary &&
      isIdentifier(write.left) &&
      write.left.text !== binding &&
      isIdentifier(write.right) &&
      write.right.text === binding
    ) {
      temporary = write.left.text;
      allowed.add(write);
      continue;
    }

    const target = staticMember(write.left);
    if (!target || !isIdentifier(target.receiver)) {
      continue;
    }
    const receiver = target.receiver.text;
    const externalAlias =
      isClassExpression(initializer) && receiver === temporary;
    if ((receiver === binding || externalAlias) && !record(write, receiver)) {
      return;
    }
  }

  const setup = {node: cls, name: binding, temporary, writes};
  return safeReferences(variable, setup, allowed) ? setup : undefined;
}

function safeReferences(
  variable: VariableDeclaration,
  {node: cls, name, temporary: alias}: ClassSetup,
  allowed: Set<Node>
) {
  const file = variable.getSourceFile();
  if (alias) {
    let declared = false;
    for (const statement of file.statements) {
      if (!isVariableStatement(statement)) continue;
      for (const item of statement.declarationList.declarations) {
        if (!isIdentifier(item.name) || item.name.text !== alias) continue;
        if (declared || item.initializer || item.end > variable.pos) {
          return false;
        }
        allowed.add(item.name);
        declared = true;
      }
    }
    if (!declared) {
      return false;
    }
  }
  function escapes(node: Node): boolean {
    if (node === variable.name || allowed.has(node)) {
      return false;
    }
    if (!isIdentifier(node)) {
      return !!node.forEachChild(escapes);
    }
    if (node.text === alias) {
      return true;
    }
    if (node.text !== name || (node.pos >= cls.pos && node.end <= cls.end)) {
      return false;
    }
    const parent = node.parent;
    if (!parent || node.pos < variable.end) {
      return true;
    }
    if (isExportSpecifier(parent) || isExpressionWithTypeArguments(parent)) {
      return false;
    }
    // Leave the actual helper identity and class replacement to the
    // supplementary strategy. No arbitrary call can borrow the prototype.
    if (isBinaryExpression(parent) && parent.left === node) {
      return !directReplacement(parent, name, file);
    }
    if (isCallExpression(parent) && parent.arguments[1] === node) {
      if (directReplacement(parent.parent, name, file) === parent) {
        return false;
      }
      // The registry strategy checks the receiver in the installed program.
      return !(
        isExpressionStatement(parent.parent) &&
        parent.parent.parent === file &&
        isPropertyAccessExpression(parent.expression) &&
        isIdentifier(parent.expression.expression) &&
        parent.expression.name.text === 'define' &&
        isStringLiteralLikeNode(parent.arguments[0])
      );
    }
    if (
      !isPropertyAccessExpression(parent) ||
      parent.expression !== node ||
      parent.name.text !== 'prototype'
    ) {
      return true;
    }
    const outer = parent.parent;
    return (
      !isCallExpression(outer) ||
      outer.arguments[1] !== parent ||
      !isArrayLiteralExpression(outer.arguments[0]) ||
      !isExpressionStatement(outer.parent) ||
      outer.parent.parent !== file
    );
  }
  return !escapes(file);
}
