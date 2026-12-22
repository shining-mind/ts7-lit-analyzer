import type {SourceRange} from '../contracts.js';
import type {TemplateAnalysisResult} from './analysis.js';
import {HtmlScanner, type MarkupToken} from './html-scanner.js';
import type {LitTemplateDocument} from './lit-document.js';
import {mapSourcePosition, mapVirtualPosition} from './source-map.js';

export interface MarkupPosition extends MarkupToken {
  document: LitTemplateDocument;
  range: SourceRange;
  parent?: string;
}

export interface MarkupLocation extends MarkupToken {
  range: SourceRange;
}

export function markupPosition(
  result: Pick<TemplateAnalysisResult, 'documents'>,
  offset: number,
  mode: 'completion' | 'hover' | 'definition'
): MarkupPosition | undefined {
  const documents = result.documents.filter(
    (doc) => doc.templateRange.start <= offset && offset < doc.templateRange.end
  );
  const document = documents.sort(
    (a, b) => b.templateRange.start - a.templateRange.start
  )[0];
  if (!document || document.hasStaticValueUncertainty) return;
  const token = markupLocation(document, offset, mode);
  if (!token) return;
  const element = document.elements.find(
    (item) => item.startTagRange.start === token.startTagStart
  );
  const parent = element?.parentId
    ? document.elements.find((item) => item.elementId === element.parentId)
    : undefined;
  return {...token, document, ...(parent ? {parent: parent.tagName} : {})};
}

export function markupLocation(
  document: Pick<LitTemplateDocument, 'mappings' | 'virtualText' | 'issues'>,
  offset: number,
  mode: 'completion' | 'hover' | 'definition'
): MarkupLocation | undefined {
  if (document.issues.some((issue) => issue.code === 'cooked-text-unavailable'))
    return;
  const {mappings, virtualText} = document;
  const at = mapSourcePosition(mappings, offset);
  // A raw CR or CRLF maps to an enclosing LF. The left edge immediately
  // a value prefix can still be an exact edit. The projection verifies
  // the source whitespace before allowing a repair at the end of a line.
  const newline =
    mode === 'completion' &&
    at?.mapping.kind === 'enclosing' &&
    at.mapping.sourceRange.start === offset &&
    virtualText[at.mapping.virtualRange.start] === '\n';
  const before =
    at && !newline
      ? undefined
      : mapSourcePosition(mappings, offset - 1)?.virtualPosition;
  const cursor =
    at?.virtualPosition ?? (before === undefined ? undefined : before + 1);
  if (cursor === undefined) {
    return;
  }

  const completion = mode === 'completion';
  const token = new HtmlScanner().tokenAt(
    virtualText,
    cursor,
    completion && document.issues.length > 0
  );
  if (
    !token ||
    (newline &&
      !token.missingClosingQuote &&
      !(
        token.kind === 'value' &&
        token.start === token.end &&
        virtualText[cursor - 1] === '='
      )) ||
    (!completion &&
      ((token.kind === 'value' &&
        (mode !== 'definition' || token.name !== 'slot')) ||
        cursor >= token.end ||
        cursor < token.start - token.modifier.length))
  ) {
    return;
  }
  const {start, end} = token;
  if (completion && cursor < start) {
    return;
  }
  const first = mapVirtualPosition(mappings, start);
  const last = mapVirtualPosition(mappings, end - 1);
  const empty = start === end;
  if (
    !empty &&
    (!first ||
      !last ||
      first.mapping !== last.mapping ||
      first.sourcePosition === undefined ||
      last.sourcePosition === undefined)
  ) {
    return;
  }

  const range = empty
    ? {start: offset, end: offset}
    : {start: first!.sourcePosition!, end: last!.sourcePosition! + 1};
  if (/[\r\n]/.test(virtualText.slice(start, end))) {
    return;
  }
  return {...token, range};
}

export function encodeValue(value: string, quoted: boolean) {
  if (!value.isWellFormed() || value.includes('\0') || (!quoted && !value)) {
    return;
  }
  return value.replace(/[&"'<>`\\\r\n]|\$(?=\{)|[\s=]/gu, (character) => {
    if (quoted && /^[^\S\r\n]$|^=$/u.test(character)) {
      return character;
    }
    return character === '&' ? '&amp;' : '&#' + character.codePointAt(0) + ';';
  });
}
