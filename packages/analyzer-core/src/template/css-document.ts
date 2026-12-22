import type {DefaultTreeAdapterTypes} from 'parse5';
import type {
  AnalysisIssue,
  SourceRange,
  TaggedTemplateRecord,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {deepFreeze} from './deep-freeze.js';
import {
  mapTemplate,
  mapVirtualPosition,
  virtualCharacterIndex,
  type SourceMapping,
  type VirtualTemplate,
} from './source-map.js';

export interface CssTemplateDocument {
  fileName: string;
  language: 'css' | 'scss';
  origin: 'tag' | 'style';
  /** The complete tagged template, including the enclosing HTML tag for style bodies. */
  templateRange: SourceRange;
  /** Original source between the backticks or style delimiters. */
  sourceRange: SourceRange;
  virtualText: string;
  mappings: readonly SourceMapping[];
  issues: readonly AnalysisIssue[];
  parentElementId?: string;
}

export function cssTemplate(
  record: TaggedTemplateRecord,
  markers: readonly string[],
  language: CssTemplateDocument['language']
): CssTemplateDocument {
  const virtual = mapTemplate(record, markers, 'css');
  return deepFreeze({
    fileName: record.fileName,
    language,
    origin: 'tag' as const,
    templateRange: record.range,
    sourceRange: {
      start: record.staticSegments[0]!.rawRange.start,
      end: record.staticSegments.at(-1)!.rawRange.end,
    },
    virtualText: virtual.text,
    mappings: virtual.mappings,
    issues: virtual.issues,
  });
}

function sliceMappings(
  mappings: readonly SourceMapping[],
  start: number,
  end: number
) {
  const result: SourceMapping[] = [];
  // Keep omitted line continuations between the two delimiter characters.
  const first = virtualCharacterIndex(mappings, start - 1);
  for (let i = first; i < mappings.length; i++) {
    const mapping = mappings[i]!;
    const range = mapping.virtualRange;
    if (range.start > end || (range.start === end && range.end > end)) break;
    if (i === first && range.end === start) continue;
    const left = Math.max(start, range.start);
    const right = Math.min(end, range.end);
    const sourceRange =
      mapping.kind === 'exact'
        ? {
            start: mapping.sourceRange.start + left - range.start,
            end: mapping.sourceRange.end - (range.end - right),
          }
        : mapping.sourceRange;
    result.push({
      ...mapping,
      sourceRange,
      virtualRange: {start: left - start, end: right - start},
    });
  }

  return result;
}

export function styleBody(
  element: DefaultTreeAdapterTypes.Element,
  parentElementId: string,
  record: TaggedTemplateRecord,
  virtual: VirtualTemplate,
  issues: AnalysisIssue[]
): CssTemplateDocument | undefined {
  if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return undefined;
  const location = element.sourceCodeLocation!;
  const tag = location.startTag!;
  const type = element.attrs
    .find((attr) => attr.name === 'type')
    ?.value.trim()
    .toLowerCase();
  if (
    element.attrs.some(
      (attr) => attr.name === 'lang' || attr.name === 'language'
    )
  )
    return undefined;

  const start = tag.endOffset;
  const end = location.endTag?.startOffset;
  const first =
    virtual.mappings[virtualCharacterIndex(virtual.mappings, start - 1)];
  const last =
    end === undefined
      ? undefined
      : virtual.mappings[virtualCharacterIndex(virtual.mappings, end)];
  const sourceStart =
    first?.kind === 'exact'
      ? first.sourceRange.start + start - first.virtualRange.start
      : first?.sourceRange.end;
  const sourceEnd =
    last?.kind === 'exact' && end !== undefined
      ? last.sourceRange.start + end - last.virtualRange.start
      : last?.sourceRange.start;
  const dynamicType = element.attrs.some((attr) => {
    const range = location.attrs?.[attr.name];
    if (!range) return false;
    const mappings = virtual.mappings;
    for (
      let i = virtualCharacterIndex(mappings, range.startOffset);
      i < mappings.length;
      i++
    ) {
      const mapping = mappings[i]!;
      if (mapping.virtualRange.start >= range.endOffset) break;
      if (
        mapping.kind === 'interpolation' &&
        (attr.name === 'type' ||
          attr.name === '.type' ||
          mapping.virtualRange.start < range.startOffset + attr.name.length)
      )
        return true;
    }

    return false;
  });
  if (
    end === undefined ||
    sourceStart === undefined ||
    sourceEnd === undefined ||
    dynamicType
  ) {
    issues.push({
      code: 'style-region-uncertain',
      message: 'The style body or its language cannot be determined.',
      fileName: record.fileName,
      range: {
        start:
          mapVirtualPosition(virtual.mappings, tag.startOffset)
            ?.sourcePosition ?? record.range.start,
        end: sourceStart ?? record.range.end,
      },
    });
    return undefined;
  }

  if (type && type !== 'text/css') return undefined;
  return deepFreeze({
    origin: 'style' as const,
    language: 'css' as const,
    fileName: record.fileName,
    templateRange: record.range,
    parentElementId,
    sourceRange: {start: sourceStart, end: sourceEnd},
    virtualText: virtual.text.slice(start, end),
    mappings: sliceMappings(virtual.mappings, start, end),
    issues: [],
  });
}
