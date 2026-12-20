import {
  isClassDeclaration,
  isMethodDeclaration,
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
}

function* segments(file: SourceFile) {
  for (const statement of file.statements) {
    if (!isClassDeclaration(statement)) continue;
    for (const member of statement.members) {
      if (!isMethodDeclaration(member) || !member.body) continue;
      for (const item of member.body.statements) {
        if (
          !isReturnStatement(item) ||
          !item.expression ||
          !isTaggedTemplateExpression(item.expression)
        )
          continue;
        const {template} = item.expression;
        if (template.kind === SyntaxKind.NoSubstitutionTemplateLiteral) {
          yield template;
        } else {
          yield template.head;
          for (const span of template.templateSpans) yield span.literal;
        }
      }
    }
  }
}

/** Prove that the entire difference is inside one static segment on both ASTs. */
export function methodTemplateEdit(
  before: SourceFile,
  after: SourceFile
): TemplateEdit | undefined {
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
  const previous = segments(before);
  for (const current of segments(after)) {
    const old = previous.next().value;
    if (
      !old ||
      old.kind !== current.kind ||
      old.getStart() !== current.getStart()
    )
      return;
    if (old.end <= start) continue;
    const tail =
      old.kind === SyntaxKind.TemplateTail ||
      old.kind === SyntaxKind.NoSubstitutionTemplateLiteral;
    if (
      start > old.getStart() &&
      end <= old.end - (tail ? 1 : 2) &&
      current.end === old.end + delta
    ) {
      return {start, end, delta};
    }
    return;
  }
  return undefined;
}
