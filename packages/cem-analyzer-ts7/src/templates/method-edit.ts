import type {Checker} from 'typescript/async';
import {
  isArrayTypeNode,
  isArrowFunction,
  isClassDeclaration,
  isExpressionStatement,
  isFunctionTypeNode,
  isIdentifier,
  isNumericLiteral,
  isPropertyAccessExpression,
  isStringLiteral,
  isVariableStatement,
  type Expression,
  type Node,
  type TaggedTemplateExpression,
  isMethodDeclaration,
  isNewExpression,
  isReturnStatement,
  isTaggedTemplateExpression,
  NodeFlags,
  SyntaxKind,
  type SourceFile,
} from 'typescript/ast';

export interface TemplateEdit {
  start: number;
  end: number;
  delta: number;
  shiftsOffsets: boolean;
}

function roots(file: SourceFile, offset: number) {
  const statement = file.statements.find(
    (node) => node.pos <= offset && offset < node.end
  );
  if (!statement) return [];
  if (isExpressionStatement(statement)) return [statement.expression];
  if (isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((item) =>
      item.initializer ? [item.initializer] : []
    );
  }
  if (!isClassDeclaration(statement)) return [];
  const method = statement.members.find(
    (item) => item.pos <= offset && offset < item.end
  );
  if (!method || !isMethodDeclaration(method) || !method.body) return [];
  return method.body.statements.flatMap((item) =>
    (isReturnStatement(item) || isExpressionStatement(item)) && item.expression
      ? [item.expression]
      : []
  );
}

/** Only visit a path containing the edit. A nested tag can occur in an
 * interpolation callback even when the outer return is not itself a tag. */
function containingTag(file: SourceFile, start: number, end: number) {
  let tag: TaggedTemplateExpression | undefined;
  function visit(node: Node) {
    if (node.pos > start || node.end <= end) return;
    // Dispatch metadata includes the exact constructor expression. A
    // nested template there can change public text as well as coordinates.
    if (
      isNewExpression(node) &&
      node.expression.pos <= start &&
      end <= node.expression.end
    )
      return;
    if (isTaggedTemplateExpression(node) && node.template.getStart() < start)
      tag = node;
    node.forEachChild(visit);
  }
  for (const root of roots(file, start)) visit(root);
  return tag;
}

function staticPart(
  {template}: TaggedTemplateExpression,
  start: number,
  end: number
) {
  const parts =
    template.kind === SyntaxKind.NoSubstitutionTemplateLiteral
      ? [template]
      : [template.head, ...template.templateSpans.map((span) => span.literal)];
  return parts.find((part) => {
    const tail =
      part.kind === SyntaxKind.TemplateTail ||
      part.kind === SyntaxKind.NoSubstitutionTemplateLiteral;
    return start > part.getStart() && end <= part.end - (tail ? 1 : 2);
  });
}

export function changedRange(before: SourceFile, after: SourceFile) {
  if ((before.flags | after.flags) & NodeFlags.ThisNodeOrAnySubNodesHasError)
    return;
  const left = before.text;
  const right = after.text;
  let start = 0;
  while (start < left.length && left[start] === right[start]) start++;
  let end = left.length;
  const delta = right.length - left.length;
  while (
    end > start &&
    end + delta > start &&
    left[end - 1] === right[end + delta - 1]
  )
    end--;
  // Editor ranges count UTF-16 code units. A replacement of the same
  // length can still move a native declaration in the UTF-8 input.
  const shiftsOffsets =
    delta !== 0 || Buffer.byteLength(left) !== Buffer.byteLength(right);
  return {start, end, delta, shiftsOffsets};
}

function difference(before: SourceFile, after: SourceFile) {
  const change = changedRange(before, after);
  if (!change) return;
  const {start, end, delta} = change;
  const old = containingTag(before, start, end);
  const current = containingTag(after, start, end + delta);
  if (
    !old ||
    !current ||
    old.getStart() !== current.getStart() ||
    old.template.getStart() !== current.template.getStart() ||
    old.end + delta !== current.end
  )
    return;
  return {old, current, edit: change};
}

function inStaticPart({
  old,
  current,
  edit,
}: NonNullable<ReturnType<typeof difference>>) {
  const {start, end, delta} = edit;
  const left = staticPart(old, start, end);
  const right = staticPart(current, start, end + delta);
  return (
    left &&
    right &&
    left.kind === right.kind &&
    left.getStart() === right.getStart() &&
    right.end === left.end + delta
  );
}

/** Prove that the entire difference is inside one static segment on both ASTs. */
export function methodTemplateEdit(
  before: SourceFile,
  after: SourceFile
): TemplateEdit | undefined {
  const change = difference(before, after);
  return change && inStaticPart(change) ? change.edit : undefined;
}

function simpleRead(node: Expression): boolean {
  if (isPropertyAccessExpression(node))
    return isIdentifier(node.name) && simpleRead(node.expression);
  return (
    node.kind === SyntaxKind.ThisKeyword ||
    node.kind === SyntaxKind.TrueKeyword ||
    node.kind === SyntaxKind.FalseKeyword ||
    node.kind === SyntaxKind.NullKeyword ||
    isIdentifier(node) ||
    isStringLiteral(node) ||
    isNumericLiteral(node)
  );
}

function substitutions(
  {template}: TaggedTemplateExpression,
  start: number,
  end: number
) {
  if (template.kind === SyntaxKind.NoSubstitutionTemplateLiteral) return [];
  let previous = template.head.end;
  const stable: string[] = [];
  for (const span of template.templateSpans) {
    const from = previous - 2;
    const to = span.literal.getStart() + 1;
    previous = span.literal.end;
    const text = span.getSourceFile().text.slice(from, to);
    if (to <= start || from >= end) stable.push(text);
    else if (
      !simpleRead(span.expression) ||
      text.includes('/*') ||
      text.includes('//')
    )
      return;
  }
  return stable;
}

// Removing an argument must not change overload selection or infer a new
// return type. Require a single explicit non-generic rest signature.
async function fixedResult(checker: Checker, node: TaggedTemplateExpression) {
  const {parent} = node;
  if (
    !isIdentifier(node.tag) ||
    !(
      ((isReturnStatement(parent) || isExpressionStatement(parent)) &&
        parent.expression === node) ||
      (isArrowFunction(parent) && parent.body === node)
    )
  )
    return false;
  const signatureType = await checker.getTypeAtLocation(node.tag);
  if (!signatureType || signatureType.isErrorType()) return false;
  const signatures = await signatureType.getCallSignatures();
  const [signature] = signatures;
  if (
    signatures.length !== 1 ||
    !signature?.hasRestParameter ||
    signature.typeParameters?.length
  )
    return false;
  const declaration = await signature.declaration?.resolve();
  if (
    !declaration ||
    !isFunctionTypeNode(declaration) ||
    declaration.typeParameters?.length ||
    declaration.parameters.length !== 2 ||
    !declaration.type ||
    declaration.type.kind === SyntaxKind.TypePredicate
  )
    return false;
  const rest = declaration.parameters[1]!;
  return (
    !!rest.dotDotDotToken &&
    !!rest.type &&
    isArrayTypeNode(rest.type) &&
    rest.type.elementType.kind === SyntaxKind.UnknownKeyword
  );
}

/** A continuously watched caller may also prove a simple substitution edit. */
export async function observedBindingEdit(
  before: SourceFile,
  after: SourceFile,
  prior: Checker,
  next: Checker
): Promise<TemplateEdit | undefined> {
  const change = difference(before, after);
  if (!change) return;
  const {old, current, edit} = change;
  if (inStaticPart(change)) return edit;
  const {start, end, delta} = edit;
  const left = substitutions(old, start, end);
  const right = substitutions(current, start, end + delta);
  if (
    !left ||
    !right ||
    left.length !== right.length ||
    left.some((text, i) => text !== right[i])
  )
    return;
  if ((await fixedResult(prior, old)) && (await fixedResult(next, current)))
    return edit;
  return;
}
