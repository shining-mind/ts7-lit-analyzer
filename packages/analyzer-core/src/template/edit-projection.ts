import type {SourceRange} from '../contracts.js';
import {encodeValue, type MarkupPosition} from './markup-position.js';
import type {CssTemplateDocument} from './css-document.js';
import {
  type LitElementRecord,
  type LitTemplateDocument,
  elementRecord,
  parseMarkupFragment,
  visitElements,
} from './lit-document.js';
import {matchedNames} from './static-names.js';
import {mapVirtualPosition, virtualCharacterIndex} from './source-map.js';

export interface TemplateEdit {
  range: SourceRange;
  newText: string;
}

export type EditProjection =
  | {ok: true; fileName: string; edits: readonly TemplateEdit[]}
  | {
      ok: false;
      reason:
        | 'foreign'
        | 'stale'
        | 'cancelled'
        | 'uncertain'
        | 'invalid'
        | 'protected'
        | 'unsafe';
    };

export type EditableDocument = LitTemplateDocument | CssTemplateDocument;

function splitCharacter(text: string, offset: number) {
  return (
    (text[offset - 1] === '\r' && text[offset] === '\n') ||
    (/[\uD800-\uDBFF]/.test(text[offset - 1] ?? '') &&
      /[\uDC00-\uDFFF]/.test(text[offset] ?? ''))
  );
}

export function exactTemplateRange(
  doc: EditableDocument,
  {start, end}: SourceRange
): SourceRange | undefined {
  if (
    !('elements' in doc) &&
    start === 0 &&
    end === 0 &&
    !doc.virtualText.length &&
    doc.sourceRange.start === doc.sourceRange.end
  ) {
    return doc.sourceRange;
  }
  const index = virtualCharacterIndex(doc.mappings, start);
  const at = doc.mappings[index];
  const before =
    at && start > at.virtualRange.start ? at : doc.mappings[index - 1];
  const mapping = start === end && at?.kind !== 'exact' ? before : at;
  if (mapping?.kind !== 'exact' || end > mapping.virtualRange.end)
    return undefined;
  if (
    start === end &&
    (at?.kind === 'boundary' ||
      before?.kind === 'boundary' ||
      (before?.kind === 'exact' && at?.kind === 'exact' && before !== at))
  )
    return undefined;

  const shift = mapping.sourceRange.start - mapping.virtualRange.start;
  return {start: start + shift, end: end + shift};
}

function apply(text: string, edits: readonly TemplateEdit[]) {
  const parts: string[] = [];
  let offset = 0;
  for (const {range, newText} of edits) {
    parts.push(text.slice(offset, range.start), newText);
    offset = range.end;
  }

  parts.push(text.slice(offset));
  return parts.join('');
}

// New delimiters can span adjacent edits, or appear after deleting the text
// between two unchanged characters. Check both joins in the combined result.
function unsafeJoins(text: string, edits: readonly TemplateEdit[]) {
  let shift = 0;
  for (const {range, newText} of edits) {
    const start = range.start + shift;
    for (const edge of [start, start + newText.length]) {
      if (
        splitCharacter(text, edge) ||
        (text[edge - 1] === '$' && text[edge] === '{') ||
        (text.slice(edge - 2, edge) === '\\0' && /\d/.test(text[edge] ?? ''))
      )
        return true;
    }

    shift += newText.length - (range.end - range.start);
  }

  return false;
}

function preservesHtmlRegions(
  doc: LitTemplateDocument,
  edits: readonly TemplateEdit[],
  updated: string
) {
  const styles = doc.elements
    .filter((element) => element.tagName === 'style')
    .sort((a, b) => a.range.start - b.range.start);
  const boundaries = new Set<string>();
  let index = 0;
  let shift = 0;
  for (const style of styles) {
    while (
      index < edits.length &&
      edits[index]!.range.end <= style.range.start
    ) {
      const {range, newText} = edits[index++]!;
      shift += newText.length - (range.end - range.start);
    }

    if (
      !style.endTagRange ||
      (index < edits.length && edits[index]!.range.start < style.range.end)
    )
      return false;
    boundaries.add(
      `${style.startTagRange.end + shift}:${style.endTagRange.start + shift}`
    );
  }

  // An edit beside a projected name may turn the name into text or extend it.
  index = 0;
  shift = 0;
  const names = doc.mappings
    .filter((mapping) => mapping.kind === 'static-name')
    .map((mapping) => {
      const {start, end} = mapping.virtualRange;
      while (index < edits.length && edits[index]!.range.end <= start) {
        const {range, newText} = edits[index++]!;
        shift += newText.length - (range.end - range.start);
      }

      return {
        ...mapping,
        virtualRange: {start: start + shift, end: end + shift},
      };
    });
  if (
    !names.length &&
    !styles.length &&
    !updated.toLowerCase().includes('<style')
  )
    return true;

  const elements: LitElementRecord[] = [];
  let valid = true;
  const tree = parseMarkupFragment(updated, doc.svgFragment, {
    sourceCodeLocationInfo: true,
    onParseError() {
      valid = false;
    },
  });
  visitElements(tree, (element) => {
    if (names.length && element.sourceCodeLocation?.startTag)
      elements.push(
        elementRecord(element, `element-${elements.length}`, updated)
      );
    if (element.tagName !== 'style') return;
    const loc = element.sourceCodeLocation;
    if (
      !loc?.startTag ||
      !loc.endTag ||
      !boundaries.delete(`${loc.startTag.endOffset}:${loc.endTag.startOffset}`)
    )
      valid = false;
  });
  return (
    valid &&
    !boundaries.size &&
    (!names.length || matchedNames(elements, names, updated))
  );
}

// When a value is missing the parser can consume the *next* attribute
// as its value, producing errors if that attribute also has an equals sign.
// Prove one repair on a private copy. This does not authorize general edits.
async function canSupplyQuotes(
  position: MarkupPosition,
  source: string,
  isBareSibling: (name: string) => Promise<boolean>
) {
  const {document, start, end, quote, startTagStart, tagName, name, range} =
    position;
  const {virtualText: text, mappings, issues} = document;
  const delimiter = quote ?? '=';
  const repair = quote ?? '""';
  const shift = start + repair.length - end;
  if (
    text[start - 1] !== delimiter ||
    source[range.start - 1] !== delimiter ||
    issues.some((i) => i.code !== 'html-parse-error')
  )
    return false;
  const suffix = text.slice(end);
  const next = end + (/^[\t\n\f\r ]*/.exec(suffix)?.[0].length ?? 0);
  const rawNext = mapVirtualPosition(mappings, next)?.sourcePosition;
  if (
    rawNext === undefined ||
    !/^[\t\n\f\r ]*$/.test(source.slice(range.end, rawNext))
  )
    return false;
  const tagEnd = /^\/?>/.test(text.slice(next));
  if (!tagEnd && next === end) return false;

  let valid = true;
  let matched = false;
  let bare: string | undefined;
  const preview = parseMarkupFragment(
    text.slice(0, start) + repair + suffix,
    document.svgFragment,
    {
      sourceCodeLocationInfo: true,
      onParseError() {
        valid = false;
      },
    }
  );
  visitElements(preview, (element) => {
    const location = element.sourceCodeLocation;
    if (
      location?.startTag?.startOffset !== startTagStart ||
      element.tagName !== tagName
    )
      return;
    const attr = location.attrs?.[name.toLowerCase()];
    matched =
      attr?.endOffset === start + repair.length &&
      element.attrs.some(
        (item) => item.name === name.toLowerCase() && item.value === ''
      );
    if (!matched || tagEnd) return;
    const neighbor = Object.values(location.attrs ?? {}).find(
      (item) => item.startOffset === next + shift
    );
    if (!neighbor) {
      valid = false;
      return;
    }
    const token = text.slice(next, neighbor.endOffset - shift);
    if (!token.includes('=')) bare = token;
  });
  if (!valid || !matched) return false;
  // A bare word can also be the old value. Only a distinct known
  // attribute starting on another line can be treated as a sibling.
  return (
    bare === undefined ||
    (/[\r\n]/.test(text.slice(start, next)) && isBareSibling(bare))
  );
}

/** Prepare the projection once for all choices at this cursor. */
export async function valueInserter(
  position: MarkupPosition,
  source: string,
  isBareSibling: (name: string) => Promise<boolean>
) {
  const {document, start, end, quote, range} = position;
  const missing = position.missingClosingQuote || (!quote && start === end);
  if (
    missing
      ? !(await canSupplyQuotes(position, source, isBareSibling))
      : document.issues.length
  )
    return;
  return (value: string) => {
    const encoded = encodeValue(value, missing || !!quote);
    if (encoded === undefined) return;
    const newText = !missing
      ? encoded
      : quote
        ? encoded + quote
        : '"' + encoded + '"';
    const result = projectExactEdits(
      document,
      [{range: {start, end}, newText}],
      source
    );
    if (
      result.ok &&
      result.edits[0]?.range.start === range.start &&
      result.edits[0]?.range.end === range.end
    )
      return newText;
    return;
  };
}

export function projectTemplateEdits(
  document: EditableDocument,
  input: readonly TemplateEdit[],
  source: string
): EditProjection {
  if (document.issues.length) return {ok: false, reason: 'uncertain'};
  return projectExactEdits(document, input, source);
}

function projectExactEdits(
  document: EditableDocument,
  input: readonly TemplateEdit[],
  source: string
): EditProjection {
  const {virtualText, templateRange} = document;
  if (
    source[templateRange.end - 1] !== '`' ||
    ('hasStaticValueUncertainty' in document &&
      document.hasStaticValueUncertainty)
  )
    return {ok: false, reason: 'uncertain'};
  const edits = input.toSorted(
    (a, b) => a.range.start - b.range.start || a.range.end - b.range.end
  );
  const projected: TemplateEdit[] = [];
  let previous: SourceRange | undefined;
  for (const {range, newText} of edits) {
    const {start, end} = range;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end < start ||
      end > virtualText.length ||
      typeof newText !== 'string' ||
      (previous && (start < previous.end || start === previous.start))
    )
      return {ok: false, reason: 'invalid'};

    const mapped = exactTemplateRange(document, range);
    if (
      !mapped ||
      splitCharacter(virtualText, start) ||
      splitCharacter(virtualText, end) ||
      splitCharacter(source, mapped.start) ||
      splitCharacter(source, mapped.end) ||
      source.slice(mapped.start, mapped.end) !== virtualText.slice(start, end)
    )
      return {ok: false, reason: 'protected'};

    if (/[\\`]|\$\{|\r(?!\n)/.test(newText) || !newText.isWellFormed())
      return {ok: false, reason: 'unsafe'};
    projected.push({range: mapped, newText});
    previous = range;
  }

  const updated = apply(virtualText, edits);
  if (unsafeJoins(apply(source, projected), projected))
    return {ok: false, reason: 'unsafe'};
  if (
    'elements' in document
      ? !preservesHtmlRegions(document, edits, updated)
      : document.origin === 'style' &&
        /<\/style(?=[\t\n\f\r />])/i.test(updated)
  )
    return {ok: false, reason: 'unsafe'};

  return {ok: true, fileName: document.fileName, edits: projected};
}
