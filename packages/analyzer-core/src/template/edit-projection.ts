import type {SourceRange} from '../contracts.js';
import type {CssTemplateDocument} from './css-document.js';
import {
  type LitElementRecord,
  type LitTemplateDocument,
  elementRecord,
  visitElements,
} from './lit-document.js';
import {matchedNames} from './static-names.js';
import {virtualCharacterIndex} from './source-map.js';
import {parseFragment} from 'parse5';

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

function exactRange(
  doc: EditableDocument,
  {start, end}: SourceRange
): SourceRange | undefined {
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
  const tree = parseFragment(updated, {
    sourceCodeLocationInfo: true,
    onParseError() {
      valid = false;
    },
  });
  visitElements(tree, (element) => {
    if (names.length && element.sourceCodeLocation?.startTag)
      elements.push(elementRecord(element, `element-${elements.length}`));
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

export function projectTemplateEdits(
  document: EditableDocument,
  input: readonly TemplateEdit[],
  source: string
): EditProjection {
  const {virtualText, templateRange} = document;
  if (
    document.issues.length ||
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

    const mapped = exactRange(document, range);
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
