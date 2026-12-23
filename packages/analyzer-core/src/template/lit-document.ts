import {
  defaultTreeAdapter,
  html,
  parseFragment,
  type ParserOptions,
  type DefaultTreeAdapterMap,
  type DefaultTreeAdapterTypes,
} from 'parse5';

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
  namespace?: 'svg';
  parentId?: string;
  tagRange?: SourceRange;
  suppressedRange?: SourceRange;
  elementId: string;
  tagName: string;
  /** UTF-16 offsets in `LitTemplateDocument.virtualText`, not source offsets. */
  range: SourceRange;
  /** UTF-16 offsets in `LitTemplateDocument.virtualText`, not source offsets. */
  startTagRange: SourceRange;
  /** UTF-16 offsets in `LitTemplateDocument.virtualText`, not source offsets. */
  endTagRange?: SourceRange;
  /** Only foreign elements honor the self-closing flag in HTML. */
  selfClosing?: boolean;
}

export interface LitBindingRecord {
  namespace?: 'svg';
  kind: LitBindingKind;
  shape: LitBindingShape;
  elementId?: string;
  elementTagName?: string;
  name?: string;
  /** UTF-16 offsets in the original TypeScript source. */
  nameRange?: SourceRange;
  /** Decoded HTML text segments surrounding the expressions, in source order. */
  strings?: readonly string[];
  valueRange?: SourceRange;
  expressionIndexes: readonly number[];
  /** UTF-16 offsets in the original TypeScript source. */
  expressionRanges: readonly SourceRange[];
}

export interface LitTemplateDocument {
  svgFragment?: boolean;
  fileName: string;
  templateRange: SourceRange;
  virtualText: string;
  mappings: readonly SourceMapping[];
  elements: readonly LitElementRecord[];
  bindings: readonly LitBindingRecord[];
  issues: readonly AnalysisIssue[];
  hasStaticValueUncertainty: boolean;
  hasUnfinishedMarkup?: boolean;
}

export interface LitDocumentOptions {
  svgFragment?: boolean;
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

export function parseMarkupFragment(
  text: string,
  svgFragment: boolean | undefined,
  options: ParserOptions<DefaultTreeAdapterMap>
): DefaultTreeAdapterTypes.DocumentFragment {
  const context = svgFragment
    ? defaultTreeAdapter.createElement('svg', html.NS.SVG, [])
    : null;
  return parseFragment(context, text, options);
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
    ...(options.svgFragment && {svgFragment: true}),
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

  const parserOptions: ParserOptions<DefaultTreeAdapterMap> = {
    sourceCodeLocationInfo: true,
    onParseError(error) {
      if (error.code.startsWith('eof-')) document.hasUnfinishedMarkup = true;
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
  };

  let fragment = parseMarkupFragment(
    virtual.text,
    options.svgFragment,
    parserOptions
  );

  if (issues.some((issue) => issue.code === 'html-parse-error')) {
    const recovered = recoverInterruptedTags(fragment, virtual.text);
    if (recovered !== undefined) {
      document.hasUnfinishedMarkup = true;
      fragment = parseMarkupFragment(recovered, options.svgFragment, {
        sourceCodeLocationInfo: true,
      });
    }
  }

  const interpolationMappings = virtual.mappings.filter(
    (mapping) => mapping.kind === 'interpolation'
  );
  const ids = new Map<DefaultTreeAdapterTypes.ParentNode, string>();
  const ignored = new Set<DefaultTreeAdapterTypes.Element>();
  const commentExpressions = new Set<number>();
  visitElements(
    fragment,
    (element) => {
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

      ids.set(element, elementId);
      const item = elementRecord(element, elementId, virtual.text);
      const parent = element.parentNode && ids.get(element.parentNode);
      if (parent) item.parentId = parent;
      const start = item.startTagRange.start + 1;
      const tagRange = sourceRangeForVirtualRange(
        virtual.mappings,
        start,
        start + element.tagName.length
      );
      if (tagRange) item.tagRange = tagRange;
      if (ignored.has(element) && item.range.end > item.range.start) {
        const suppressed = sourceRangeForVirtualRange(
          virtual.mappings,
          item.range.start,
          item.range.end
        );
        if (suppressed) item.suppressedRange = suppressed;
      }
      elements.push(item);

      for (const attribute of element.attrs) {
        // parse5 adjusts SVG names after recording lowercase tokenizer locations.
        const key = attribute.prefix
          ? attribute.prefix + ':' + attribute.name
          : attribute.name;
        const attributeLocation =
          location.attrs?.[item.namespace === 'svg' ? key.toLowerCase() : key];
        if (attributeLocation) {
          bindings.push(
            createAttributeBinding(
              virtual.text,
              virtual.mappings,
              interpolationMappings,
              markers,
              item,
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
    },
    (node) => {
      let ignore = false;
      for (const child of node.childNodes) {
        if ('data' in child) {
          const location = child.sourceCodeLocation;
          if (!location) continue;
          const embedded = interpolationMappingsInRange(interpolationMappings, {
            start: location.startOffset,
            end: location.endOffset,
          });
          for (const mapping of embedded)
            if (mapping.expressionIndex !== undefined)
              commentExpressions.add(mapping.expressionIndex);
          if (!ignore && /(?:^|\s)@ts-ignore(?:\s|$)/.test(child.data)) {
            ignore =
              !embedded.length &&
              virtual.text.startsWith('<!--', location.startOffset) &&
              virtual.text.slice(location.endOffset - 3, location.endOffset) ===
                '-->';
          }
        } else if ('tagName' in child) {
          if (ignore && child.sourceCodeLocation?.startTag) ignored.add(child);
          ignore = false;
        } else if (!('value' in child) || child.value.trim()) ignore = false;
      }
    }
  );

  if (
    names?.size &&
    (issues.some((issue) => issue.code === 'html-parse-error') ||
      !matchedNames(elements, virtual.mappings, virtual.text))
  ) {
    return parseHtml(record, {
      ...options,
      uncertainExpressionIndexes: [...uncertain, ...names.keys()],
    });
  }

  addFallbackAttributeBindings(
    record,
    virtual.text,
    virtual.mappings,
    interpolationMappings,
    scanHtmlAttributeValues(virtual.text, interpolationMappings, elements),
    bindings,
    elements,
    uncertain
  );
  addChildBindings(
    record,
    commentExpressions.size
      ? interpolationMappings.filter(
          (item) =>
            item.expressionIndex === undefined ||
            !commentExpressions.has(item.expressionIndex)
        )
      : interpolationMappings,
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

/**
 * parse5 can consume a following closing tag as attributes of an unfinished
 * start tag. Remove only the interrupted prefix from the parser input, keeping
 * UTF-16 offsets intact. Completion still scans the original virtual text.
 */
function recoverInterruptedTags(
  fragment: DefaultTreeAdapterTypes.DocumentFragment,
  text: string
) {
  const spans: SourceRange[] = [];
  visitElements(fragment, (element) => {
    const location = element.sourceCodeLocation;
    if (!location?.startTag) {
      return;
    }

    let offset = element.tagName.indexOf('<');
    if (offset >= 0) {
      spans.push({
        start: location.startOffset,
        end: location.startOffset + 1 + offset,
      });
      return;
    }

    for (const {name} of element.attrs) {
      offset = name.indexOf('<');
      const attribute = location.attrs?.[name];
      if (offset >= 0 && attribute) {
        spans.push({
          start: location.startOffset,
          end: attribute.startOffset + offset,
        });
        return;
      }
    }
  });

  if (!spans.length) {
    return;
  }

  const parts: string[] = [];
  let previous = 0;
  for (const {start, end} of spans.sort((a, b) => a.start - b.start)) {
    parts.push(text.slice(previous, start), ' '.repeat(end - start));
    previous = end;
  }

  parts.push(text.slice(previous));
  return parts.join('');
}

export function elementRecord(
  element: DefaultTreeAdapterTypes.Element,
  elementId: string,
  text: string
): LitElementRecord {
  const location = element.sourceCodeLocation!;
  if (!location.startTag)
    throw new Error('Expected a source-backed start tag.');
  return {
    elementId,
    ...(element.namespaceURI !== html.NS.HTML &&
      text.endsWith('/>', location.startTag.endOffset) && {selfClosing: true}),
    ...(element.namespaceURI === html.NS.SVG && {namespace: 'svg'}),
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
  visit: (element: DefaultTreeAdapterTypes.Element) => void,
  siblings?: (node: DefaultTreeAdapterTypes.ParentNode) => void
): void {
  siblings?.(node);
  for (const child of node.childNodes) {
    if ('tagName' in child) {
      visit(child);
      visitElements(child, visit, siblings);
      if ('content' in child) visitElements(child.content, visit, siblings);
    }
  }
}

function bindingOwner(owner: LitElementRecord) {
  return {
    elementId: owner.elementId,
    elementTagName: owner.tagName,
    ...(owner.namespace && {namespace: owner.namespace}),
  };
}

function createAttributeBinding(
  virtualText: string,
  mappings: readonly SourceMapping[],
  interpolationMappings: readonly SourceMapping[],
  markers: readonly string[],
  owner: LitElementRecord,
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

  const strings: string[] = [];
  let offset = 0;
  for (const index of expressionIndexes) {
    const marker = markers[index];
    const end = value.indexOf(marker, offset);
    if (end < 0) break;
    strings.push(value.slice(offset, end));
    offset = end + marker.length;
  }
  strings.push(value.slice(offset));
  const prefix = virtualText
    .slice(nameEnd, location.end)
    .match(/^\s*=\s*(["']?)/);
  const valueRange =
    prefix &&
    sourceRangeForVirtualRange(
      mappings,
      nameEnd + prefix[0].length,
      location.end - prefix[1].length
    );
  return {
    ...(valueRange ? {valueRange} : {}),
    ...(kind === 'element' ? {} : {strings}),
    kind,
    shape,
    ...bindingOwner(owner),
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
      ...(owner ? bindingOwner(owner) : {}),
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
      ...(owner ? bindingOwner(owner) : {}),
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
