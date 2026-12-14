import {parseFragment, type DefaultTreeAdapterTypes} from 'parse5';

import type {
  AnalysisIssue,
  SourceRange,
  TaggedTemplateRecord,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {deepFreeze} from './deep-freeze.js';
import {matchedNames} from './static-names.js';
import {styleBody, type CssTemplateDocument} from './css-document.js';
import {
  scanHtmlAttributeValues,
  type HtmlAttributeValueContext,
} from './html-scanner.js';
import {
  mapTemplate,
  mapVirtualPosition,
  type SourceMapping,
} from './source-map.js';

export type LitBindingKind =
  | 'property'
  | 'boolean-attribute'
  | 'event-listener'
  | 'attribute'
  | 'element'
  | 'child';

export type LitBindingShape =
  'expression-only' | 'mixed' | 'static' | 'unknown';

export interface LitElementRecord {
  elementId: string;
  tagName: string;
  /** UTF-16 offsets in `LitTemplateDocument.virtualText`, not source offsets. */
  range: SourceRange;
  /** UTF-16 offsets in `LitTemplateDocument.virtualText`, not source offsets. */
  startTagRange: SourceRange;
  /** UTF-16 offsets in `LitTemplateDocument.virtualText`, not source offsets. */
  endTagRange?: SourceRange;
}

export interface LitBindingRecord {
  kind: LitBindingKind;
  shape: LitBindingShape;
  elementId?: string;
  elementTagName?: string;
  name?: string;
  /** UTF-16 offsets in the original TypeScript source. */
  nameRange?: SourceRange;
  expressionIndexes: readonly number[];
  /** UTF-16 offsets in the original TypeScript source. */
  expressionRanges: readonly SourceRange[];
}

export interface LitTemplateDocument {
  fileName: string;
  templateRange: SourceRange;
  virtualText: string;
  mappings: readonly SourceMapping[];
  elements: readonly LitElementRecord[];
  bindings: readonly LitBindingRecord[];
  issues: readonly AnalysisIssue[];
  hasStaticValueUncertainty: boolean;
}

export interface LitDocumentOptions {
  uncertainExpressionIndexes?: readonly number[];
}

export function createExpressionMarkers(
  record: TaggedTemplateRecord
): string[] {
  const staticText = record.staticSegments
    .map((segment) => segment.cookedText ?? segment.rawText)
    .join('');
  let prefix = '__ts7_lit_';
  while (staticText.includes(prefix)) prefix = `_${prefix}`;
  return record.expressions.map((_, index) => `${prefix}${index}__`);
}

export function parseLitTemplate(
  record: TaggedTemplateRecord,
  options: LitDocumentOptions = {}
): LitTemplateDocument {
  return parseHtml(record, options).document;
}

export function parseHtml(
  record: TaggedTemplateRecord,
  options: LitDocumentOptions,
  names?: ReadonlyMap<number, string>
): {document: LitTemplateDocument; styles: CssTemplateDocument[]} {
  const markers = createExpressionMarkers(record);
  const virtual = mapTemplate(record, markers, 'html', names);
  const styles: CssTemplateDocument[] = [];
  const issues = [...virtual.issues];
  const uncertain = new Set(options.uncertainExpressionIndexes ?? []);

  for (const expressionIndex of uncertain) {
    const expression = record.expressions[expressionIndex];
    if (expression && expression.range.start !== expression.range.end) {
      issues.push({
        code: 'static-value-uncertainty',
        message:
          'A possible static substitution leaves the template markup uncertain.',
        fileName: record.fileName,
        range: expression.interpolationRange,
      });
    }
  }

  const elements: LitElementRecord[] = [];
  const bindings: LitBindingRecord[] = [];
  const document: LitTemplateDocument = {
    fileName: record.fileName,
    templateRange: record.range,
    virtualText: virtual.text,
    mappings: virtual.mappings,
    elements,
    bindings,
    issues,
    hasStaticValueUncertainty: uncertain.size > 0,
  };
  // A missing segment may have contained a comment or raw-text delimiter.
  if (issues.some((issue) => issue.code === 'cooked-text-unavailable'))
    return {styles, document: deepFreeze(document)};

  const fragment = parseFragment(virtual.text, {
    sourceCodeLocationInfo: true,
    onParseError(error) {
      issues.push({
        code: 'html-parse-error',
        message: `HTML parse uncertainty: ${error.code}.`,
        fileName: record.fileName,
        range: sourceRangeAtOffset(
          virtual.mappings,
          error.startOffset,
          record.range
        ),
      });
    },
  });
  const interpolationMappings = virtual.mappings.filter(
    (mapping) => mapping.kind === 'interpolation'
  );
  const attributeValueContexts = scanHtmlAttributeValues(
    virtual.text,
    interpolationMappings
  );
  visitElements(fragment, (element) => {
    const location = element.sourceCodeLocation;
    if (!location?.startTag) return;

    const elementId = `element-${elements.length}`;
    if (
      element.tagName === 'style' &&
      !uncertain.size &&
      !virtual.issues.length
    ) {
      const style = styleBody(element, elementId, record, virtual, issues);
      if (style) styles.push(style);
    }

    elements.push(elementRecord(element, elementId));

    for (const attribute of element.attrs) {
      const attributeLocation = location.attrs?.[attribute.name];
      if (attributeLocation) {
        bindings.push(
          createAttributeBinding(
            virtual.text,
            virtual.mappings,
            interpolationMappings,
            markers,
            element.tagName,
            elementId,
            attribute.name,
            attribute.value,
            {
              start: attributeLocation.startOffset,
              end: attributeLocation.endOffset,
            },
            uncertain
          )
        );
      }
    }
  });

  if (
    names?.size &&
    (issues.some((issue) => issue.code === 'html-parse-error') ||
      !matchedNames(elements, virtual.mappings, virtual.text))
  ) {
    return parseHtml(record, {
      uncertainExpressionIndexes: [...uncertain, ...names.keys()],
    });
  }

  addFallbackAttributeBindings(
    record,
    virtual.text,
    virtual.mappings,
    interpolationMappings,
    attributeValueContexts,
    bindings,
    elements,
    uncertain
  );
  addChildBindings(
    record,
    interpolationMappings,
    bindings,
    elements,
    uncertain
  );
  if (uncertain.size > 0 || virtual.issues.length) {
    for (const binding of bindings) {
      if (
        (uncertain.size > 0 && binding.expressionIndexes.length > 0) ||
        binding.expressionRanges.some((range) => range.start === range.end)
      ) {
        binding.shape = 'unknown';
      }
    }
  }

  return {styles, document: deepFreeze(document)};
}

export function elementRecord(
  element: DefaultTreeAdapterTypes.Element,
  elementId: string
): LitElementRecord {
  const location = element.sourceCodeLocation!;
  if (!location.startTag)
    throw new Error('Expected a source-backed start tag.');
  return {
    elementId,
    tagName: element.tagName,
    range: {start: location.startOffset, end: location.endOffset},
    startTagRange: {
      start: location.startTag.startOffset,
      end: location.startTag.endOffset,
    },
    ...(location.endTag
      ? {
          endTagRange: {
            start: location.endTag.startOffset,
            end: location.endTag.endOffset,
          },
        }
      : {}),
  };
}

export function visitElements(
  node: DefaultTreeAdapterTypes.ParentNode,
  visit: (element: DefaultTreeAdapterTypes.Element) => void
): void {
  for (const child of node.childNodes) {
    if ('tagName' in child) {
      visit(child);
      visitElements(child, visit);
      if ('content' in child) visitElements(child.content, visit);
    }
  }
}

function createAttributeBinding(
  virtualText: string,
  mappings: readonly SourceMapping[],
  interpolationMappings: readonly SourceMapping[],
  markers: readonly string[],
  elementTagName: string,
  elementId: string,
  parserName: string,
  value: string,
  location: SourceRange,
  uncertain: ReadonlySet<number>
): LitBindingRecord {
  const expressionMappings = interpolationMappingsInRange(
    interpolationMappings,
    location
  );
  const expressionIndexes = expressionMappings.map(
    (mapping) => mapping.expressionIndex!
  );
  const expressionRanges = expressionMappings.map(
    (mapping) => mapping.expressionRange!
  );
  const modifier = virtualText[location.start];
  const kind: LitBindingKind =
    modifier === '.'
      ? 'property'
      : modifier === '?'
        ? 'boolean-attribute'
        : modifier === '@'
          ? 'event-listener'
          : expressionIndexes.length > 0 && value === ''
            ? 'element'
            : 'attribute';
  const hasModifier = ['.', '?', '@'].includes(modifier);
  const nameStart = location.start + (hasModifier ? 1 : 0);
  const nameEnd = attributeNameEnd(virtualText, nameStart);
  const name = virtualText.slice(nameStart, nameEnd);
  const nameRange = sourceRangeForVirtualRange(mappings, nameStart, nameEnd);
  const shape: LitBindingShape = uncertainExpression(
    expressionIndexes,
    uncertain
  )
    ? 'unknown'
    : expressionIndexes.length === 0
      ? 'static'
      : expressionIndexes.length === 1 &&
          value === markers[expressionIndexes[0]!]
        ? 'expression-only'
        : kind === 'element' && expressionIndexes.length === 1
          ? 'expression-only'
          : 'mixed';

  return {
    kind,
    shape,
    elementId,
    elementTagName,
    ...(name ? {name} : {name: parserName}),
    ...(nameRange ? {nameRange} : {}),
    expressionIndexes,
    expressionRanges,
  };
}

function interpolationMappingsInRange(
  mappings: readonly SourceMapping[],
  range: SourceRange
): readonly SourceMapping[] {
  let low = 0;
  let high = mappings.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (mappings[middle]!.virtualRange.start < range.start) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  let end = low;
  while (
    end < mappings.length &&
    mappings[end]!.virtualRange.end <= range.end
  ) {
    end++;
  }
  return mappings.slice(low, end);
}

function attributeNameEnd(virtualText: string, start: number): number {
  let end = start;
  while (end < virtualText.length && !/[\s=/>]/.test(virtualText[end]!)) {
    end++;
  }
  return end;
}

function sourceRangeForVirtualRange(
  mappings: readonly SourceMapping[],
  start: number,
  end: number
): SourceRange | undefined {
  if (end <= start) return undefined;

  const first = mapVirtualPosition(mappings, start);
  const last = mapVirtualPosition(mappings, end - 1);
  if (
    !first ||
    !last ||
    !['exact', 'enclosing'].includes(first.mapping.kind) ||
    !['exact', 'enclosing'].includes(last.mapping.kind)
  ) {
    return undefined;
  }

  const sourceStart = first.sourcePosition ?? first.mapping.sourceRange.start;
  const sourceEnd =
    last.sourcePosition === undefined
      ? last.mapping.sourceRange.end
      : last.sourcePosition + 1;
  return sourceEnd > sourceStart
    ? {start: sourceStart, end: sourceEnd}
    : undefined;
}

function uncertainExpression(
  indexes: readonly number[],
  uncertain: ReadonlySet<number>
): boolean {
  return indexes.some((index) => uncertain.has(index));
}

function addFallbackAttributeBindings(
  record: TaggedTemplateRecord,
  virtualText: string,
  mappings: readonly SourceMapping[],
  interpolationMappings: readonly SourceMapping[],
  attributeValueContexts: readonly (HtmlAttributeValueContext | undefined)[],
  bindings: LitBindingRecord[],
  elements: readonly LitElementRecord[],
  uncertain: ReadonlySet<number>
): void {
  const collected = new Set(
    bindings.flatMap((binding) => binding.expressionIndexes)
  );
  const elementsByStartTag = new Map(
    elements.map((element) => [element.startTagRange.start, element])
  );

  for (const mapping of interpolationMappings) {
    const expressionIndex = mapping.expressionIndex;
    if (expressionIndex === undefined || collected.has(expressionIndex)) {
      continue;
    }

    const context = attributeValueContexts[expressionIndex];
    if (!context) continue;

    const modifier = ['.', '?', '@'].includes(context.name[0]!)
      ? context.name[0]!
      : '';
    const nameStart = context.nameStart + (modifier ? 1 : 0);
    const name = modifier ? context.name.slice(1) : context.name;
    const owner = elementsByStartTag.get(context.startTagStart);
    const kind: LitBindingKind =
      modifier === '.'
        ? 'property'
        : modifier === '?'
          ? 'boolean-attribute'
          : modifier === '@'
            ? 'event-listener'
            : 'attribute';
    const nameRange = sourceRangeForVirtualRange(
      mappings,
      nameStart,
      nameStart + name.length
    );
    const after = virtualText.slice(mapping.virtualRange.end);
    const valueEndsHere = context.quote
      ? after.startsWith(context.quote)
      : /^(?:[\s/>]|$)/.test(after);
    const expressionOnly =
      context.valueStart === mapping.virtualRange.start && valueEndsHere;

    bindings.push({
      kind,
      shape:
        uncertain.has(expressionIndex) || !owner
          ? 'unknown'
          : expressionOnly
            ? 'expression-only'
            : 'mixed',
      ...(owner
        ? {elementId: owner.elementId, elementTagName: owner.tagName}
        : {}),
      name,
      ...(nameRange ? {nameRange} : {}),
      expressionIndexes: [expressionIndex],
      expressionRanges: [record.expressions[expressionIndex]!.range],
    });
    collected.add(expressionIndex);
  }
}

function addChildBindings(
  record: TaggedTemplateRecord,
  interpolationMappings: readonly SourceMapping[],
  bindings: LitBindingRecord[],
  elements: readonly LitElementRecord[],
  uncertain: ReadonlySet<number>
): void {
  const attributeExpressionIndexes = new Set(
    bindings.flatMap((binding) => binding.expressionIndexes)
  );

  let elementIndex = 0;
  const ownerStack: LitElementRecord[] = [];
  for (const mapping of interpolationMappings) {
    const expressionIndex = mapping.expressionIndex;
    if (
      expressionIndex === undefined ||
      attributeExpressionIndexes.has(expressionIndex)
    ) {
      continue;
    }

    while (
      ownerStack.at(-1) &&
      ownerStack.at(-1)!.range.end < mapping.virtualRange.start
    ) {
      ownerStack.pop();
    }
    while (
      elementIndex < elements.length &&
      elements[elementIndex]!.startTagRange.end <= mapping.virtualRange.start
    ) {
      const element = elements[elementIndex++]!;
      while (
        ownerStack.at(-1) &&
        ownerStack.at(-1)!.range.end < element.range.start
      ) {
        ownerStack.pop();
      }
      ownerStack.push(element);
    }

    while (
      ownerStack.at(-1) &&
      (ownerStack.at(-1)!.startTagRange.end > mapping.virtualRange.start ||
        ownerStack.at(-1)!.range.end < mapping.virtualRange.end)
    ) {
      ownerStack.pop();
    }
    const owner = ownerStack.at(-1);
    const expression = record.expressions[expressionIndex]!;
    bindings.push({
      kind: 'child',
      shape: uncertain.has(expressionIndex) ? 'unknown' : 'expression-only',
      ...(owner
        ? {elementId: owner.elementId, elementTagName: owner.tagName}
        : {}),
      expressionIndexes: [expressionIndex],
      expressionRanges: [expression.range],
    });
  }
}

function sourceRangeAtOffset(
  mappings: readonly SourceMapping[],
  offset: number,
  fallback: SourceRange
): SourceRange {
  const mapped = mapVirtualPosition(mappings, offset);
  if (!mapped) return fallback;
  if (mapped.sourcePosition !== undefined) {
    return {start: mapped.sourcePosition, end: mapped.sourcePosition};
  }
  return mapped.mapping.sourceRange;
}
