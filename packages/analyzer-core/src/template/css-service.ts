import {pathToFileURL} from 'node:url';
import {
  getCSSLanguageService,
  getSCSSLanguageService,
  type LanguageService,
  type Range,
  type Stylesheet,
} from 'vscode-css-languageservice';
import {TextDocument} from 'vscode-languageserver-textdocument';
import type {SourceRange} from '../contracts.js';
import type {SemanticInput} from './semantics/context.js';
import {componentEntry, type RegistryView} from '../registry.js';
import type {CssTemplateDocument} from './css-document.js';
import {componentTags, cssComponent, cssParts} from './css-metadata.js';
import {includesOffset, templateCssSelectors} from './css-selectors.js';
import {
  exactTemplateRange,
  projectTemplateEdits,
  type TemplateEdit,
} from './edit-projection.js';
import {documented, type MarkupDefinition} from './markup-definition.js';
import type {MarkupCompletion, MarkupHover} from './markup-features.js';
import {
  mapSourcePosition,
  mapVirtualPosition,
  virtualCharacterIndex,
} from './source-map.js';

export interface CssColor {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

export interface CssColorInformation {
  color: CssColor;
  range: SourceRange;
}

export interface CssColorPresentation {
  label: string;
  edit: TemplateEdit;
}

interface ParsedStylesheet {
  service: LanguageService;
  text: TextDocument;
  stylesheet: Stylesheet;
}

let css: LanguageService | undefined;
let scss: LanguageService | undefined;
const parsed = new WeakMap<CssTemplateDocument, ParsedStylesheet>();

/** Pad substitutions so the CSS parser and the template map share coordinates. */
function serviceText(document: CssTemplateDocument) {
  const {virtualText} = document;
  const chunks: string[] = [];
  let end = 0;
  for (const {kind, virtualRange: range} of document.mappings) {
    if (kind !== 'interpolation') continue;
    const left = virtualText.slice(end, range.start);
    const right = virtualText.slice(range.end);
    const statement = left.slice(
      Math.max(
        left.lastIndexOf('{'),
        left.lastIndexOf(';'),
        left.lastIndexOf('}')
      ) + 1
    );
    let placeholder = 'x';
    if (/^%|^(?:px|em|rem|vh|vw|s|ms|deg)(?![\w-])/.test(right)) {
      placeholder = '0'.repeat(range.end - range.start);
    } else if (!statement.trim() && /^\s*[;}]/.test(right)) {
      placeholder = 'all:unset';
    } else if (/^[\w-]|[\w-]$/.test(right[0] ?? '') || /[\w-]$/.test(left)) {
      placeholder = 'x'.repeat(range.end - range.start);
    }
    chunks.push(left, placeholder.padEnd(range.end - range.start));
    end = range.end;
  }
  chunks.push(virtualText.slice(end));
  return chunks.join('');
}

function parse(document: CssTemplateDocument) {
  const cached = parsed.get(document);
  if (cached) return cached;
  const {language} = document;
  const service =
    language === 'scss'
      ? (scss ??= getSCSSLanguageService())
      : (css ??= getCSSLanguageService());
  const text = TextDocument.create(
    pathToFileURL(document.fileName).href,
    language,
    0,
    serviceText(document)
  );
  const stylesheet = service.parseStylesheet(text);
  const result = {service, text, stylesheet};
  parsed.set(document, result);
  return result;
}

function offsets(text: TextDocument, range: Range) {
  return {start: text.offsetAt(range.start), end: text.offsetAt(range.end)};
}

/** Read-only results may cover complete escapes; they cannot include opaque text. */
function staticRange(
  document: CssTemplateDocument,
  range: SourceRange
): SourceRange | undefined {
  if (range.start === range.end) return exactTemplateRange(document, range);
  const {mappings} = document;
  const first = mapVirtualPosition(mappings, range.start);
  const last = mapVirtualPosition(mappings, range.end - 1);
  if (!first || !last) return;
  for (
    let index = virtualCharacterIndex(mappings, range.start);
    index < mappings.length;
    index++
  ) {
    const mapping = mappings[index]!;
    if (mapping.virtualRange.start >= range.end) break;
    if (mapping.kind !== 'exact' && mapping.kind !== 'enclosing') return;
  }
  if (
    (first.sourcePosition === undefined &&
      first.mapping.virtualRange.start !== range.start) ||
    (last.sourcePosition === undefined &&
      last.mapping.virtualRange.end !== range.end)
  )
    return;
  return {
    start: first.sourcePosition ?? first.mapping.sourceRange.start,
    end:
      last.sourcePosition === undefined
        ? last.mapping.sourceRange.end
        : last.sourcePosition + 1,
  };
}

export function cssOffset(document: CssTemplateDocument, sourceOffset: number) {
  if (
    sourceOffset < document.sourceRange.start ||
    sourceOffset > document.sourceRange.end ||
    document.issues.length
  )
    return;
  if (sourceOffset === document.sourceRange.end)
    return document.virtualText.length;
  return mapSourcePosition(document.mappings, sourceOffset)?.virtualPosition;
}

export function cssFindings(document: CssTemplateDocument, view: RegistryView) {
  if (document.issues.length) return [];
  const {service, text, stylesheet} = parse(document);
  const findings = cssParts(
    templateCssSelectors(document),
    view
  ).findings.slice();
  const substitutions = document.mappings.filter(
    ({kind}) => kind === 'interpolation'
  );
  const input = text.getText();
  for (const diagnostic of service.doValidation(text, stylesheet)) {
    const range = offsets(text, diagnostic.range);
    if (substitutions.length && String(diagnostic.code).startsWith('css-')) {
      // A parser recovery error can point at the delimiter after a substitution.
      const left = Math.max(
        input.lastIndexOf(';', range.start - 1),
        input.lastIndexOf('{', range.start - 1),
        input.lastIndexOf('}', range.start - 1)
      );
      const right = /[;{}]/.exec(input.slice(range.start));
      const end = right ? range.start + right.index : input.length;
      if (
        substitutions.some(
          (item) =>
            item.virtualRange.end > left && item.virtualRange.start <= end
        )
      )
        continue;
    }
    findings.push({range, message: diagnostic.message});
  }
  return findings.flatMap(({range, message}) => {
    const source = staticRange(document, range);
    return source ? [{range: source, message}] : [];
  });
}

function project(
  document: CssTemplateDocument,
  source: string,
  range: SourceRange,
  newText: string
) {
  const projection = projectTemplateEdits(document, [{range, newText}], source);
  return projection.ok ? projection.edits[0] : undefined;
}

function plainSnippet(text: string) {
  return text.replace(
    /\$\{\d+:([^{}]*)\}|\$\{\d+\}|\$\d+/g,
    (_token, value: string | undefined) => value ?? ''
  );
}

function documentation(
  data: string | {kind: string; value: string} | undefined
) {
  if (typeof data === 'string') return {documentation: data};
  if (data?.kind === 'markdown') return {documentationMarkdown: data.value};
  if (data) return {documentation: data.value};
  return {};
}

function propertyMetadata(view: RegistryView, tag?: string) {
  const owner = tag && cssComponent(view, tag);
  const records = new Set(componentTags(view).values());
  if (owner) records.delete(owner);
  return [...(owner ? [owner] : []), ...records].flatMap((record) =>
    (record.declaration.cssProperties ?? []).map((property) => ({
      record,
      property,
      preferred: record === owner,
    }))
  );
}

function propertyMatches(
  view: RegistryView,
  receiver: string | undefined,
  name: string
) {
  const matches = propertyMetadata(view, receiver).filter(
    (entry) => entry.property.name === name
  );
  return matches.some(({preferred}) => preferred)
    ? matches.filter(({preferred}) => preferred)
    : matches;
}

export function completeCss(
  document: CssTemplateDocument,
  offset: number,
  view: RegistryView,
  source: string,
  manifests?: SemanticInput['manifestDocumentation']
): MarkupCompletion[] {
  const {service, text, stylesheet} = parse(document);
  const selectors = templateCssSelectors(document);
  const items = new Map<string, MarkupCompletion>();
  function add(
    label: string,
    target: SourceRange,
    insertText: string,
    docs?: string | {kind: string; value: string},
    sortText?: string
  ) {
    const edit = project(document, source, target, insertText);
    if (edit)
      items.set(label, {
        kind: 'css',
        label,
        range: edit.range,
        insertText: edit.newText,
        ...documentation(docs),
        ...(sortText && {sortText}),
      });
  }
  const part = selectors.parts.find(({range}) => includesOffset(range, offset));
  if (part) {
    for (const item of cssParts(selectors, view, offset).completions) {
      add(item.name, item.range, item.name, item.description);
    }
    return [...items.values()];
  }
  const variable = selectors.variables.find(({range}) =>
    includesOffset(range, offset)
  );
  if (variable) {
    const receiver = variable.receiver;
    const prefix = variable.name.slice(0, offset - variable.range.start);
    for (const {property} of propertyMetadata(view, receiver)) {
      if (!items.has(property.name) && property.name.startsWith(prefix)) {
        add(property.name, variable.range, property.name, property.description);
      }
    }
    if (manifests) {
      for (const tag of new Set(manifests.flatMap((entry) => entry.tags))) {
        if (!cssComponent(view, tag)) continue;
        const entry = componentEntry(view, manifests, tag);
        if (entry?.source !== 'mixed') continue;
        for (const property of entry.documentation.cssProperties) {
          if (
            !items.has(property.name) &&
            property.name.startsWith(prefix) &&
            /^--[\w-]+$/.test(property.name)
          ) {
            add(
              property.name,
              variable.range,
              property.name,
              property.description
            );
          }
        }
      }
    }
  }
  const tag = selectors.tags.find(({range}) => includesOffset(range, offset));
  if (tag) {
    for (const [name, record] of componentTags(view)) {
      if (name.startsWith(tag.name.slice(0, offset - tag.range.start))) {
        add(
          name,
          tag.range,
          name,
          record.declaration.description ?? record.declaration.summary
        );
      }
    }
  }
  for (const item of service.doComplete(
    text,
    text.positionAt(offset),
    stylesheet
  ).items) {
    const edit = item.textEdit;
    if (!edit || item.additionalTextEdits?.length || items.has(item.label))
      continue;
    const range = offsets(text, 'replace' in edit ? edit.replace : edit.range);
    if (!includesOffset(range, offset)) continue;
    const insertion =
      item.insertTextFormat === 2 ? plainSnippet(edit.newText) : edit.newText;
    add(item.label, range, insertion, item.documentation, item.sortText);
  }
  return [...items.values()];
}

export function hoverCss(
  document: CssTemplateDocument,
  offset: number,
  view: RegistryView
): MarkupHover | undefined {
  const selectors = templateCssSelectors(document);
  const part = selectors.parts.find(({range}) => includesOffset(range, offset));
  const partName = part?.names.find(({range}) => includesOffset(range, offset));
  const tag = selectors.tags.find(({range}) => includesOffset(range, offset));
  const property = selectors.variables.find(
    ({name, range}) => name && includesOffset(range, offset)
  );
  if (part && partName) {
    const entry = cssComponent(view, part.tag)?.declaration.cssParts?.find(
      ({name}) => name === partName.name
    );
    const range = staticRange(document, partName.range);
    if (entry && range)
      return {
        signature: `${part.tag}::part(${entry.name})`,
        ...documentation(entry.description),
        range,
        language: 'css',
      };
  }
  if (tag) {
    const entry = cssComponent(view, tag.name)?.declaration;
    const range = staticRange(document, tag.range);
    if (entry && range)
      return {
        signature: tag.name,
        ...documentation(entry.description ?? entry.summary),
        range,
        language: 'css',
      };
  }
  if (property) {
    const receiver = property.receiver;
    const matches = propertyMatches(view, receiver, property.name);
    const range = staticRange(document, property.range);
    if (matches.length === 1 && range)
      return {
        signature: property.name,
        ...documentation(matches[0]!.property.description),
        range,
        language: 'css',
      };
  }
  const {service, text, stylesheet} = parse(document);
  const hover = service.doHover(text, text.positionAt(offset), stylesheet);
  if (!hover?.range) return;
  const span = offsets(text, hover.range);
  const range = staticRange(document, span);
  if (!range) return;
  const values = Array.isArray(hover.contents)
    ? hover.contents
    : [hover.contents];
  const contents = values
    .map((value) => (typeof value === 'string' ? value : value.value))
    .join('\n\n');
  return {
    range,
    signature: document.virtualText.slice(span.start, span.end),
    language: 'css',
    documentationMarkdown: contents,
  };
}

export function definitionCss(
  document: CssTemplateDocument,
  offset: number,
  view: RegistryView
): MarkupDefinition | undefined {
  const selectors = templateCssSelectors(document);
  const tag = selectors.tags.find(({range}) => includesOffset(range, offset));
  if (tag) {
    const record = cssComponent(view, tag.name);
    const originRange = staticRange(document, tag.range);
    if (record && originRange) {
      const target = record.declarationEvidence;
      return target.identifierRange
        ? {originRange, target}
        : documented(record, originRange, tag.name, 'tag', 'tagname');
    }
  }
  const variable = selectors.variables.find(
    ({name, range}) => name && includesOffset(range, offset)
  );
  if (!variable) return;
  const originRange = staticRange(document, variable.range);
  if (!originRange) return;
  const {service, text, stylesheet} = parse(document);
  const local = service.findDefinition(
    text,
    text.positionAt(offset),
    stylesheet
  );
  const targetRange =
    local?.uri === text.uri &&
    staticRange(document, offsets(text, local.range));
  if (targetRange && targetRange.start !== originRange.start) {
    return {
      originRange,
      target: {
        kind: 'stylesheet',
        fileName: document.fileName,
        range: targetRange,
        identifierRange: targetRange,
      },
    };
  }
  const receiver = variable.receiver;
  const targets = new Map<string, MarkupDefinition>();
  for (const {record, property} of propertyMatches(
    view,
    receiver,
    variable.name
  )) {
    const result = documented(
      record,
      originRange,
      property.name,
      'cssprop',
      'cssproperty'
    );
    const span = result?.target.identifierRange;
    if (result && span && !result.additionalTargets?.length) {
      targets.set(
        `${result.target.fileName}:${span.start}:${span.end}`,
        result
      );
    }
  }
  return targets.size === 1 ? targets.values().next().value : undefined;
}

function colors(document: CssTemplateDocument) {
  const {service, text, stylesheet} = parse(document);
  return service
    .findDocumentColors(text, stylesheet)
    .flatMap(({color, range}) => {
      const virtual = offsets(text, range);
      const source = exactTemplateRange(document, virtual);
      return source ? [{color, source, virtual, range}] : [];
    });
}

export function documentCssColors(
  document: CssTemplateDocument
): CssColorInformation[] {
  if (document.issues.length) return [];
  return colors(document).map(({color, source}) => ({color, range: source}));
}

export function cssColorPresentations(
  document: CssTemplateDocument,
  source: string,
  range: SourceRange,
  color: CssColor
): CssColorPresentation[] {
  if (
    document.issues.length ||
    !Object.values(color).every(
      (channel) => Number.isFinite(channel) && channel >= 0 && channel <= 1
    )
  )
    return [];
  const match = colors(document).find(
    ({source}) => source.start === range.start && source.end === range.end
  );
  if (!match) return [];
  const {service, text, stylesheet} = parse(document);
  return service
    .getColorPresentations(text, stylesheet, color, match.range)
    .flatMap((item) => {
      if (!item.textEdit || item.additionalTextEdits?.length) return [];
      const virtual = offsets(text, item.textEdit.range);
      if (
        virtual.start !== match.virtual.start ||
        virtual.end !== match.virtual.end
      )
        return [];
      const edit = project(document, source, virtual, item.textEdit.newText);
      return edit ? [{label: item.label, edit}] : [];
    });
}
