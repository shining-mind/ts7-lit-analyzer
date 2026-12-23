import type {TaggedTemplateRecord} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {
  isIdentifier,
  isTaggedTemplateExpression,
  isVariableDeclaration,
  isVariableDeclarationList,
  NodeFlags,
  type Node,
} from 'typescript/ast';
import {BindingContext, settleAll} from './binding-context.js';
import {mayBeLitStaticValue} from './lit-binding.js';
import type {LitElementRecord} from './lit-document.js';
import type {SourceMapping} from './source-map.js';
import {hasInvalidEscape} from './source-map.js';

const rawText =
  /^(?:script|style|title|textarea|plaintext|xmp|iframe|noembed|noframes|noscript)$/i;
const voidElement =
  /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;

/** Reuse the canonical symbol evidence already extracted for tagged templates in this file. */
export function literalNames(records: readonly TaggedTemplateRecord[]) {
  const names = new Map<number, string>();
  for (const record of records) {
    const declaration = record.tag.declaration;
    if (
      declaration?.package?.name !== 'lit-html' ||
      declaration.exportName !== 'literal' ||
      !/\/static(?:\.d\.ts|\.js)$/.test(
        declaration.fileName.replaceAll('\\', '/')
      ) ||
      record.expressions.length
    )
      continue;

    const segment = record.staticSegments[0]!;
    const name = segment.cookedText;
    if (
      name &&
      /^[a-z][a-z0-9._-]*$/i.test(name) &&
      !rawText.test(name) &&
      !hasInvalidEscape(segment.rawText)
    )
      names.set(record.range.start, name);
  }
  return names;
}

async function literalName(
  node: Node | undefined,
  names: ReadonlyMap<number, string>,
  checks: BindingContext
) {
  if (!node) return undefined;
  if (isTaggedTemplateExpression(node)) return names.get(node.getStart());
  if (!isIdentifier(node)) return undefined;

  const symbol = await checks.checker.getSymbolAtLocation(node);
  if (symbol?.declarations.length !== 1) return undefined;
  const declaration = await symbol.declarations[0]!.resolve();
  if (
    !declaration ||
    !isVariableDeclaration(declaration) ||
    !isVariableDeclarationList(declaration.parent) ||
    !(declaration.parent.flags & NodeFlags.Const) ||
    declaration.getSourceFile().fileName !== node.getSourceFile().fileName ||
    !declaration.initializer ||
    !isTaggedTemplateExpression(declaration.initializer)
  )
    return undefined;

  return names.get(declaration.initializer.getStart());
}

export async function staticSubstitutions(
  record: TaggedTemplateRecord,
  literals: ReadonlyMap<number, string>,
  checks: BindingContext
) {
  const values = await settleAll(
    record.expressions.map(async ({range}, index) => {
      const before = record.staticSegments[index]!.cookedText ?? '';
      const after = record.staticSegments[index + 1]!.cookedText ?? '';
      if (/<\/?(?:[a-z][^\s<>/]*)?$/i.test(before)) {
        if (
          literals.size &&
          /<\/?$/.test(before) &&
          /^[\t\n\f\r />]/.test(after)
        ) {
          const name = await literalName(
            await checks.expressionNode(range),
            literals,
            checks
          );
          if (name) return name;
        }

        return false;
      }

      const type = await checks.expression(range);
      return !type || (await mayBeLitStaticValue(checks.checker, type))
        ? false
        : undefined;
    })
  );

  const names = new Map<number, string>();
  const uncertainExpressionIndexes: number[] = [];
  for (const [index, value] of values.entries()) {
    if (value === false) uncertainExpressionIndexes.push(index);
    else if (value) names.set(index, value);
  }
  return {names, uncertainExpressionIndexes};
}

/** Parser recovery must not turn a comment, partial token or unmatched close into a proven name. */
export function matchedNames(
  elements: readonly LitElementRecord[],
  mappings: readonly SourceMapping[],
  text: string
) {
  const byPosition = new Map<number, LitElementRecord>();
  for (const element of elements) {
    byPosition.set(element.startTagRange.start + 1, element);
    if (element.endTagRange)
      byPosition.set(element.endTagRange.start + 2, element);
  }

  return mappings.every(({kind, virtualRange: {start, end}}) => {
    if (kind !== 'static-name') return true;
    const element = byPosition.get(start);
    if (
      !element ||
      element.tagName.toLowerCase() !== text.slice(start, end).toLowerCase()
    )
      return false;
    if (!element.endTagRange) {
      return element.selfClosing || voidElement.test(element.tagName);
    }

    return /^<\/[a-z][a-z0-9._-]*[\t\n\f\r ]*>$/i.test(
      text.slice(element.endTagRange.start, element.endTagRange.end)
    );
  });
}
