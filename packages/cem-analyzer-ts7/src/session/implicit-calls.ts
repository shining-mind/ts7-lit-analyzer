import type {Project} from 'typescript/async';
import {
  isDecorator,
  isExpressionStatement,
  isIdentifier,
  isInterfaceDeclaration,
  isMethodSignatureDeclaration,
  isPropertyAccessExpression,
  isTypeReferenceNode,
  isVariableDeclaration,
  SyntaxKind,
  type CallExpression,
  type Node,
  type SourceFile,
} from 'typescript/ast';
import {mapInBatches} from '../batches.js';
import {countWork} from '../work.js';
import {frameworkNodes} from '../strategies/abstract.js';
import {localExpression} from './implementation-edit.js';

export function valueCall(call: CallExpression) {
  return (
    !isExpressionStatement(call.parent) &&
    !isDecorator(call.parent) &&
    !localExpression(call)
  );
}

export function staticReceiver(call: CallExpression) {
  const expr = call.expression;
  return (
    isPropertyAccessExpression(expr) &&
    isIdentifier(expr.expression) &&
    !expr.questionDotToken &&
    !call.questionDotToken
  );
}

// A call may select a DOM overload without spelling the map. A single
// primitive signature on a stable library receiver cannot do so. Check
// only demanded files, and keep only the neutral result across programs.
export async function independentCalls(
  project: Project,
  files: readonly SourceFile[]
) {
  const nodes: Node[] = [];
  const owners: string[] = [];
  const independent = new Set<string>();
  for (const file of files) {
    independent.add(file.fileName);
    for (const call of frameworkNodes(file).calls) {
      if (!valueCall(call)) continue;
      const expr = call.expression;
      if (!isPropertyAccessExpression(expr) || !staticReceiver(call)) {
        independent.delete(file.fileName);
        break;
      }
      nodes.push(expr.expression, expr.name);
      owners.push(file.fileName);
    }
  }
  if (!nodes.length) return independent;
  countWork('signatureChecks', owners.length);
  const symbols = await project.checker.getSymbolAtLocation(nodes);
  const libraries = new Map<string, Promise<boolean>>();
  const verified = new Map<string, Promise<boolean>>();
  async function check(i: number) {
    const receiver = symbols[i * 2]?.valueDeclaration;
    const methods = symbols[i * 2 + 1]?.declarations;
    if (
      !receiver ||
      methods?.length !== 1 ||
      receiver.kind !== SyntaxKind.VariableDeclaration ||
      methods[0].kind !== SyntaxKind.MethodSignature
    )
      return false;
    for (const handle of [receiver, methods[0]]) {
      const path = handle.path;
      if (!libraries.has(path)) {
        countWork('metadataByPath');
        libraries.set(
          path,
          project.program
            .getSourceFileMetadataByPath(path)
            .then((info) => !!info?.isDefaultLibrary)
        );
      }
      if (!(await libraries.get(path))) return false;
    }
    const root = await receiver.resolve();
    const method = await methods[0].resolve();
    if (
      !root ||
      !isVariableDeclaration(root) ||
      !root.type ||
      !isTypeReferenceNode(root.type) ||
      root.type.typeArguments?.length ||
      !isIdentifier(root.type.typeName) ||
      !method ||
      !isMethodSignatureDeclaration(method) ||
      !method.type ||
      !isInterfaceDeclaration(method.parent) ||
      method.parent.name.text !== root.type.typeName.text
    )
      return false;
    return (
      method.type.kind === SyntaxKind.NumberKeyword ||
      method.type.kind === SyntaxKind.BooleanKeyword ||
      method.type.kind === SyntaxKind.StringKeyword ||
      method.type.kind === SyntaxKind.BigIntKeyword ||
      method.type.kind === SyntaxKind.VoidKeyword
    );
  }
  await mapInBatches(owners, 32, async (owner, i) => {
    const symbol = symbols[i * 2 + 1];
    if (!symbol) {
      independent.delete(owner);
      return;
    }
    const key = JSON.stringify([symbols[i * 2]?.id, symbol.id]);
    let pending = verified.get(key);
    if (!pending) {
      pending = check(i);
      verified.set(key, pending);
    }
    if (!(await pending)) independent.delete(owner);
  });
  return independent;
}
