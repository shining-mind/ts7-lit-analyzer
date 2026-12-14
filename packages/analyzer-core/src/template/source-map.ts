import type {
  AnalysisIssue,
  SourceRange,
  TaggedTemplateRecord,
  TaggedTemplateSegment,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {HtmlScanner} from './html-scanner.js';

export type SourceMappingKind =
  'exact' | 'enclosing' | 'boundary' | 'interpolation' | 'static-name';

export interface SourceMapping {
  kind: SourceMappingKind;
  virtualRange: SourceRange;
  sourceRange: SourceRange;
  expressionRange?: SourceRange;
  expressionIndex?: number;
}

export interface VirtualTemplate {
  text: string;
  mappings: readonly SourceMapping[];
  issues: readonly AnalysisIssue[];
}

export interface VirtualPositionMapping {
  mapping: SourceMapping;
  sourcePosition?: number;
}

export interface SourcePositionMapping {
  mapping: SourceMapping;
  virtualPosition?: number;
}

export function buildVirtualTemplate(
  record: TaggedTemplateRecord,
  markers: readonly string[]
): VirtualTemplate {
  return mapTemplate(record, markers, 'html');
}

export function mapTemplate(
  record: TaggedTemplateRecord,
  markers: readonly string[],
  language: 'html' | 'css',
  names?: ReadonlyMap<number, string>
): VirtualTemplate {
  let text = '';
  const mappings: SourceMapping[] = [];
  const issues: AnalysisIssue[] = [];
  const scanner = language === 'html' ? new HtmlScanner() : undefined;

  if (markers.length !== record.expressions.length) {
    issues.push({
      code: 'template-marker-count-mismatch',
      message: 'The number of expression markers does not match the template.',
      fileName: record.fileName,
      range: record.range,
    });
  }

  for (let index = 0; index < record.staticSegments.length; index++) {
    const segment = record.staticSegments[index]!;
    if (
      segment.cookedText === undefined ||
      segment.cookedText.length > segment.rawText.length ||
      hasInvalidEscape(segment.rawText)
    ) {
      issues.push({
        code: 'cooked-text-unavailable',
        message: 'The cooked template segment is unavailable.',
        fileName: record.fileName,
        range: segment.rawRange,
      });
    } else {
      const virtualStart = text.length;
      text += segment.cookedText;
      scanner?.write(segment.cookedText);
      mappings.push(...mapStaticSegment(segment, virtualStart));
    }

    const expression = record.expressions[index];
    const marker = markers[index];
    if (expression && marker !== undefined) {
      if (expression.range.start === expression.range.end) {
        issues.push({
          code: 'incomplete-template-expression',
          message: 'The interpolation requires an expression.',
          fileName: record.fileName,
          range: expression.interpolationRange,
        });
      }

      const nextSegment = record.staticSegments[index + 1];
      const attribute = scanner?.attributeValueContext();
      const needsSeparator =
        nextSegment?.cookedText?.startsWith('/>') === true &&
        attribute !== undefined &&
        attribute.quote === undefined;
      const virtualStart = text.length;
      const name = names?.get(index);
      text += name ?? marker;
      scanner?.write(name ?? marker);
      mappings.push({
        kind: name ? 'static-name' : 'interpolation',
        virtualRange: {start: virtualStart, end: text.length},
        sourceRange: expression.interpolationRange,
        expressionRange: expression.range,
        expressionIndex: index,
      });

      if (needsSeparator && nextSegment) {
        const separatorStart = text.length;
        text += ' ';
        scanner?.write(' ');
        mappings.push({
          kind: 'boundary',
          sourceRange: {
            start: nextSegment.rawRange.start,
            end: nextSegment.rawRange.start,
          },
          virtualRange: {start: separatorStart, end: text.length},
        });
      }
    }
  }

  return {text, mappings, issues};
}

// The TS7 preview can return the raw text as cooked text for invalid escapes.
export function hasInvalidEscape(raw: string): boolean {
  for (let i = raw.indexOf('\\'); i >= 0; i = raw.indexOf('\\', i + 1)) {
    const code = raw[++i];
    if (code === undefined || /[1-9]/.test(code)) return true;
    if (code === '0' && /\d/.test(raw[i + 1] ?? '')) return true;
    if (code === 'x' && !/^[\da-f]{2}/i.test(raw.slice(i + 1))) return true;
    if (code === 'u') {
      const match = /^(?:[\da-f]{4}|\{([\da-f]+)\})/i.exec(raw.slice(i + 1));
      if (!match || (match[1] && Number.parseInt(match[1], 16) > 0x10ffff))
        return true;
    }
  }

  return false;
}

function mapStaticSegment(
  segment: TaggedTemplateSegment,
  virtualStart: number
): SourceMapping[] {
  const raw = segment.rawText;
  const cooked = segment.cookedText!;
  const mappings: SourceMapping[] = [];
  let rawIndex = 0;
  let cookedIndex = 0;

  while (rawIndex < raw.length || cookedIndex < cooked.length) {
    if (
      rawIndex < raw.length &&
      cookedIndex < cooked.length &&
      raw[rawIndex] === cooked[cookedIndex] &&
      raw[rawIndex] !== '\r' &&
      raw[rawIndex] !== '\\'
    ) {
      const rawRunStart = rawIndex;
      const cookedRunStart = cookedIndex;
      while (
        rawIndex < raw.length &&
        cookedIndex < cooked.length &&
        raw[rawIndex] === cooked[cookedIndex] &&
        raw[rawIndex] !== '\r' &&
        raw[rawIndex] !== '\\'
      ) {
        rawIndex++;
        cookedIndex++;
      }
      pushExactRun(mappings, segment.rawRange.start, virtualStart, {
        rawStart: rawRunStart,
        rawEnd: rawIndex,
        cookedStart: cookedRunStart,
        cookedEnd: cookedIndex,
      });
      continue;
    }

    if (raw.startsWith('\r\n', rawIndex) && cooked[cookedIndex] === '\n') {
      pushMapping(mappings, {
        kind: 'enclosing',
        sourceRange: {
          start: segment.rawRange.start + rawIndex,
          end: segment.rawRange.start + rawIndex + 2,
        },
        virtualRange: {
          start: virtualStart + cookedIndex,
          end: virtualStart + cookedIndex + 1,
        },
      });
      rawIndex += 2;
      cookedIndex++;
      continue;
    }

    if (raw[rawIndex] === '\r' && cooked[cookedIndex] === '\n') {
      pushMapping(mappings, {
        kind: 'enclosing',
        sourceRange: {
          start: segment.rawRange.start + rawIndex,
          end: segment.rawRange.start + rawIndex + 1,
        },
        virtualRange: {
          start: virtualStart + cookedIndex,
          end: virtualStart + cookedIndex + 1,
        },
      });
      rawIndex++;
      cookedIndex++;
      continue;
    }

    if (raw[rawIndex] === '\\') {
      const rawLength = templateEscapeLength(raw.slice(rawIndex));
      const isLineContinuation = /^\\(?:\r\n|\r|\n|\u2028|\u2029)/.test(
        raw.slice(rawIndex)
      );
      if (isLineContinuation) {
        pushMapping(mappings, {
          kind: 'boundary',
          sourceRange: {
            start: segment.rawRange.start + rawIndex,
            end: segment.rawRange.start + rawIndex + rawLength,
          },
          virtualRange: {
            start: virtualStart + cookedIndex,
            end: virtualStart + cookedIndex,
          },
        });
        rawIndex += rawLength;
        continue;
      }

      const cookedLength = /^\\u[\dA-Fa-f]{4}/.test(raw.slice(rawIndex))
        ? 1
        : cookedCodePointLength(cooked, cookedIndex);
      pushMapping(mappings, {
        kind: 'enclosing',
        sourceRange: {
          start: segment.rawRange.start + rawIndex,
          end: segment.rawRange.start + rawIndex + rawLength,
        },
        virtualRange: {
          start: virtualStart + cookedIndex,
          end: virtualStart + cookedIndex + cookedLength,
        },
      });
      rawIndex += rawLength;
      cookedIndex += cookedLength;
      continue;
    }

    const cookedLength = Math.min(
      cookedCodePointLength(cooked, cookedIndex),
      cooked.length - cookedIndex
    );
    pushMapping(mappings, {
      kind: 'enclosing',
      sourceRange: {
        start: segment.rawRange.start + rawIndex,
        end: segment.rawRange.start + Math.min(rawIndex + 1, raw.length),
      },
      virtualRange: {
        start: virtualStart + cookedIndex,
        end: virtualStart + cookedIndex + cookedLength,
      },
    });
    rawIndex++;
    cookedIndex += cookedLength;
  }

  return mappings;
}

function templateEscapeLength(raw: string): number {
  const match =
    /^\\(?:\r\n|\r|\n|\u2028|\u2029|x[\dA-Fa-f]{2}|u\{[\dA-Fa-f]+\}|u[\dA-Fa-f]{4}|.)/u.exec(
      raw
    );
  return match?.[0].length ?? 1;
}

function cookedCodePointLength(cooked: string, index: number): number {
  if (index >= cooked.length) return 0;
  const codePoint = cooked.codePointAt(index)!;
  return codePoint > 0xffff ? 2 : 1;
}

function pushExactRun(
  mappings: SourceMapping[],
  rawBase: number,
  virtualBase: number,
  run: {
    rawStart: number;
    rawEnd: number;
    cookedStart: number;
    cookedEnd: number;
  }
): void {
  if (run.rawStart === run.rawEnd) return;
  pushMapping(mappings, {
    kind: 'exact',
    sourceRange: {
      start: rawBase + run.rawStart,
      end: rawBase + run.rawEnd,
    },
    virtualRange: {
      start: virtualBase + run.cookedStart,
      end: virtualBase + run.cookedEnd,
    },
  });
}

function pushMapping(mappings: SourceMapping[], mapping: SourceMapping): void {
  const previous = mappings.at(-1);
  if (
    previous?.kind === 'exact' &&
    mapping.kind === 'exact' &&
    previous.sourceRange.end === mapping.sourceRange.start &&
    previous.virtualRange.end === mapping.virtualRange.start
  ) {
    previous.sourceRange.end = mapping.sourceRange.end;
    previous.virtualRange.end = mapping.virtualRange.end;
    return;
  }
  mappings.push(mapping);
}

/** Find the segment containing a character, skipping zero-width boundaries at its offset. */
export function virtualCharacterIndex(
  mappings: readonly SourceMapping[],
  offset: number
) {
  let low = 0;
  let high = mappings.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (mappings[middle]!.virtualRange.end <= offset) low = middle + 1;
    else high = middle;
  }

  return low;
}

export function mapVirtualPosition(
  mappings: readonly SourceMapping[],
  position: number
): VirtualPositionMapping | undefined {
  const mapping = findMapping(mappings, position, 'virtualRange');
  if (!mapping) return undefined;
  return {
    mapping,
    ...(mapping.kind === 'exact'
      ? {
          sourcePosition:
            mapping.sourceRange.start + position - mapping.virtualRange.start,
        }
      : {}),
  };
}

export function mapSourcePosition(
  mappings: readonly SourceMapping[],
  position: number
): SourcePositionMapping | undefined {
  const mapping = findMapping(mappings, position, 'sourceRange');
  if (!mapping) return undefined;
  return {
    mapping,
    ...(mapping.kind === 'exact'
      ? {
          virtualPosition:
            mapping.virtualRange.start + position - mapping.sourceRange.start,
        }
      : {}),
  };
}

function findMapping(
  mappings: readonly SourceMapping[],
  position: number,
  rangeKind: 'virtualRange' | 'sourceRange'
): SourceMapping | undefined {
  let low = 0;
  let high = mappings.length;

  while (low < high) {
    const middle = (low + high) >>> 1;
    const mapping = mappings[middle]!;
    const range = mapping[rangeKind];
    if (position < range.start) {
      high = middle;
    } else if (
      position > range.end ||
      (position === range.end && range.start !== range.end)
    ) {
      low = middle + 1;
    } else {
      return mapping;
    }
  }

  return undefined;
}
