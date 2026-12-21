import {
  getJSDocCommentsAndTags,
  isCallExpression,
  isClassDeclaration,
  isClassExpression,
  isFunctionDeclaration,
  isInterfaceDeclaration,
  isImportDeclaration,
  isMethodDeclaration,
  isTypePredicateNode,
  type Node,
  type SourceFile,
} from 'typescript/ast';
import {isDeepStrictEqual} from 'node:util';
import {
  collectMemberDocumentation,
  isDispatchEventCall,
} from '../discovery/jsdoc.js';
import {builtInFrameworkStrategies} from '../strategies/index.js';
import {changedRange} from '../templates/method-edit.js';

function contributes(node: Node): boolean {
  if (
    isClassDeclaration(node) ||
    isClassExpression(node) ||
    isInterfaceDeclaration(node)
  ) {
    return true;
  }
  if (isCallExpression(node)) {
    if (
      isDispatchEventCall(node) ||
      builtInFrameworkStrategies.some((strategy) =>
        strategy.isCandidateCall(node)
      )
    ) {
      return true;
    }
  }

  return !!node.forEachChild((child) => contributes(child) || undefined);
}

const isolated = new WeakMap<Node, boolean>();
function independentBody(node: Node) {
  if (
    !(isMethodDeclaration(node) || isFunctionDeclaration(node)) ||
    !node.type ||
    isTypePredicateNode(node.type) ||
    !node.body
  )
    return;
  let verified = isolated.get(node.body);
  if (verified === undefined) {
    verified = !contributes(node.body);
    isolated.set(node.body, verified);
  }
  return verified ? node.body : undefined;
}

/** Expressions confined to a method implementation do not contribute an
 * inferred type to the exported signature. The method's own parameters,
 * decorators, result and enclosing class still participate. */
export function localExpression(node: Node) {
  const source = node.getSourceFile();
  if (source.isDeclarationFile || !/\.[cm]?tsx?$/i.test(source.fileName))
    return false;
  for (let child = node; child.parent; child = child.parent) {
    const owner = child.parent;
    if (isClassDeclaration(owner) || isClassExpression(owner)) return false;
    if (isMethodDeclaration(owner) || isFunctionDeclaration(owner))
      return child === independentBody(owner);
  }
  return false;
}

function bodyAt(file: SourceFile, start: number, end: number) {
  const statement = file.statements.find(
    (item) => item.pos <= start && end < item.end
  );
  if (!statement) return;
  const method = isClassDeclaration(statement)
    ? statement.members.find(
        (member) => member.pos <= start && end < member.end
      )
    : statement;
  if (!method) return;
  const body = independentBody(method);
  if (!body || body.getStart() >= start || body.end <= end) return;
  return body;
}

function documentation(node: Node) {
  const fact = collectMemberDocumentation(node);
  // A property assignment gives the documentation an owner, but its
  // name alone contributes no member, attribute or navigation target.
  return fact.ignored ||
    fact.member ||
    fact.evidence.length ||
    fact.attributes.length
    ? fact
    : undefined;
}

/** A method with a declared result cannot change an inferred public result
 * through its body. Constructors, accessors and nested declarations need
 * ordinary discovery. Check imports independently of this proof. */
export function implementationEdit(before: SourceFile, after: SourceFile) {
  if (!/\.[cm]?tsx?$/i.test(before.fileName)) return;
  const edit = changedRange(before, after);
  if (!edit) return;
  const {start, end, delta} = edit;
  const old = bodyAt(before, start, end);
  if (!old) return;
  const current = bodyAt(after, start, end + delta);
  if (
    current &&
    old.getStart() === current.getStart() &&
    old.end + delta === current.end &&
    old.parent.kind === current.parent.kind &&
    (!isMethodDeclaration(old.parent) ||
      isDeepStrictEqual(
        documentation(old.parent),
        documentation(current.parent)
      ))
  )
    return edit;
  return;
}

/** A bare import can change reachability and registrations without changing
 * a single binding in its importer. Prove that all other statements and
 * attached comments are identical up to one uniform offset shift. */
export function sideEffectEdit(before: SourceFile, after: SourceFile) {
  const change = changedRange(before, after);
  if (!change) return;
  const {delta} = change;
  let {shiftsOffsets} = change;
  const retained = (source: SourceFile) =>
    source.statements.filter(
      (node) =>
        !isImportDeclaration(node) || node.importClause || node.attributes
    );
  const old = retained(before);
  const current = retained(after);
  if (old.length !== current.length) return;
  let start = 0;
  let end = before.text.length;
  let shifted = false;
  for (const [i, left] of old.entries()) {
    const right = current[i];
    const text = before.text.slice(left.pos, left.end).trimStart();
    if (
      left.kind !== right.kind ||
      text !== after.text.slice(right.pos, right.end).trimStart()
    )
      return;
    if (!shifted && left.end === right.end && left.end <= change.start) {
      start = left.end;
      continue;
    }
    if (right.end - left.end !== delta) return;
    // Two bare imports can trade places across an unchanged declaration.
    // Equal totals do not prove that the intervening offsets stayed put.
    // The retained statement text is identical, so compare just the gaps.
    if (!shiftsOffsets && left.end <= change.end) {
      const gapStart = old[i - 1]?.end ?? 0;
      const gapEnd = left.end - text.length;
      shiftsOffsets =
        Buffer.byteLength(before.text.slice(gapStart, gapEnd)) !==
        Buffer.byteLength(after.text.slice(gapStart, gapEnd));
    }
    // The same comment text can be trailing trivia in one program and
    // leading documentation in the other when only a newline moves.
    if (text.startsWith('/')) {
      const attached = (node: Node) =>
        getJSDocCommentsAndTags(node).map((item) => [
          item.pos - node.end,
          item.end - node.end,
        ]);
      if (!isDeepStrictEqual(attached(left), attached(right))) return;
    }
    if (!shifted) end = left.end - text.length;
    shifted = true;
  }
  // Comments among imports may be file directives or documentation for
  // a neighbouring declaration. Reconcile them through normal discovery.
  if (
    /\/[*/]/.test(before.text.slice(start, end)) ||
    /\/[*/]/.test(after.text.slice(start, end + delta))
  )
    return;
  return {start, end, delta, shiftsOffsets};
}
