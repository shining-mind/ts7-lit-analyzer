import type {SourceRange} from '../contracts.js';
import type {CssTemplateDocument} from './css-document.js';

type Language = CssTemplateDocument['language'];
const identifier = /^-?(?:[a-z_]|[^\p{ASCII}])(?:[\w-]|[^\p{ASCII}])*$/iu;
const typeSelector = /^([a-z][\w-]*)(?=[.#:[]|$)/i;
const partFunction = /::part\(([\s\w\u0080-\uFFFF-]*)(\)|$)/gi;

interface CssPartArguments {
  tag: string;
  range: SourceRange;
  names: CssName[];
  closed: boolean;
}

interface CssName {
  name: string;
  range: SourceRange;
}

export interface CssSelectors {
  tags: CssName[];
  parts: CssPartArguments[];
  variables: (CssName & {receiver?: string})[];
}

/** Retain offsets while hiding syntax that cannot establish a static receiver. */
export function maskCss(text: string, language: Language): string {
  const tokens =
    language === 'scss'
      ? /\/\*[^]*?(?:\*\/|$)|\/\/[^\r\n]*|"(?:\\[^]|[^"\\\r\n])*(?:"|$)|'(?:\\[^]|[^'\\\r\n])*(?:'|$)|#\{[^}]*\}|\\[^]/g
      : /\/\*[^]*?(?:\*\/|$)|"(?:\\[^]|[^"\\\r\n])*(?:"|$)|'(?:\\[^]|[^'\\\r\n])*(?:'|$)|\\[^]/g;
  return text.replace(tokens, (token, offset: number) => {
    if (
      token.startsWith('/*') ||
      (token.startsWith('//') && text[offset - 1] !== ':')
    ) {
      return token.replace(/[^\r\n]/g, ' ');
    }
    return '\0'.repeat(token.length);
  });
}

function scanCompound(
  text: string,
  scope: number,
  start: number,
  end: number,
  result: CssSelectors
) {
  const compound = text.slice(start, end);
  const match = typeSelector.exec(compound);
  const tag = match?.[1];
  if (!tag || compound.includes('\0')) return;
  if (tag.includes('-') || !scope) {
    result.tags.push({name: tag, range: {start, end: start + tag.length}});
  }
  if (!tag.includes('-')) return;

  // Ignore occurrences in attribute selectors and arguments of other functions.
  let depth = 0;
  for (const token of compound.matchAll(/[()[\]]|::part\(/gi)) {
    const offset = token.index;
    if (token[0].length > 1) {
      if (depth === 0) {
        partFunction.lastIndex = offset;
        const part = partFunction.exec(compound);
        if (part?.index === offset) {
          const argumentsStart = start + offset + token[0].length;
          const names = [...part[1]!.matchAll(/\S+/g)].map((item) => ({
            name: item[0],
            range: {
              start: argumentsStart + item.index,
              end: argumentsStart + item.index + item[0].length,
            },
          }));
          if (names.every((item) => identifier.test(item.name))) {
            result.parts.push({
              tag,
              names,
              closed: part[2] === ')',
              range: {
                start: argumentsStart,
                end: argumentsStart + part[1]!.length,
              },
            });
          }
        }
      }
      depth++;
    } else if (token[0] === '(' || token[0] === '[') {
      depth++;
    } else {
      depth = Math.max(0, depth - 1);
    }
  }
}

function scanSelector(
  text: string,
  scope: number,
  start: number,
  end: number,
  result: CssSelectors
) {
  const prelude = text.slice(start, end);
  if (!prelude.trim() || /^\s*[@$%]|^\s*--[\w-]+\s*:/.test(prelude)) return;
  let depth = 0;
  let first = start;
  let receiver: string | undefined;
  let list = false;
  function collect(at: number) {
    if (first === at) return;
    scanCompound(text, scope, first, at, result);
    const last = result.tags.at(-1);
    receiver =
      last?.range.start === first && last.name.includes('-')
        ? last.name
        : undefined;
  }
  for (const token of prelude.matchAll(/[()[\]]|[\s>+~,|]/g)) {
    if (token[0] === '(' || token[0] === '[') {
      depth++;
    } else if (token[0] === ')' || token[0] === ']') {
      depth = Math.max(0, depth - 1);
    } else if (!depth) {
      const at = start + token.index;
      collect(at);
      if (token[0] === ',') list = true;
      first = at + 1;
    }
  }
  collect(end);
  return list ? undefined : receiver;
}

export function cssSelectors(text: string, language: Language): CssSelectors {
  const masked = maskCss(text, language);
  const result: CssSelectors = {tags: [], parts: [], variables: []};
  let start = 0;
  const receivers: (string | undefined)[] = [];
  const variables = masked.matchAll(
    /(?:\bvar\(\s*|(?:^|[;{])\s*(?=--))(--[\w-]*|(?=[\s),;}]|$))/g
  );
  let next = variables.next();
  function recordVariables(before: number) {
    while (!next.done && next.value.index + next.value[0].length <= before) {
      const match = next.value;
      const name = match[1]!;
      const end = match.index + match[0].length;
      const receiver = receivers.at(-1);
      result.variables.push({
        name,
        range: {start: end - name.length, end},
        ...(receiver && {receiver}),
      });
      next = variables.next();
    }
  }
  let depth = 0;
  for (const token of masked.matchAll(/[()[\]{};]/g)) {
    if (token[0] === '(' || token[0] === '[') {
      depth++;
    } else if (token[0] === ')' || token[0] === ']') {
      depth = Math.max(0, depth - 1);
    } else if (!depth) {
      if (token[0] === '{') {
        recordVariables(token.index);
        receivers.push(
          scanSelector(masked, receivers.length, start, token.index, result)
        );
      } else if (token[0] === '}') {
        recordVariables(token.index);
        receivers.pop();
      }
      start = token.index + 1;
    }
  }
  scanSelector(masked, receivers.length, start, masked.length, result);
  recordVariables(masked.length);
  return result;
}

export function includesOffset(range: SourceRange, offset: number) {
  return range.start <= offset && offset <= range.end;
}

const templateSelectors = new WeakMap<CssTemplateDocument, CssSelectors>();

export function templateCssSelectors(
  document: CssTemplateDocument
): CssSelectors {
  const cached = templateSelectors.get(document);
  if (cached) return cached;
  const chunks: string[] = [];
  let end = 0;
  for (const mapping of document.mappings) {
    if (mapping.kind !== 'interpolation') continue;
    const range = mapping.virtualRange;
    chunks.push(
      document.virtualText.slice(end, range.start),
      '\0'.repeat(range.end - range.start)
    );
    end = range.end;
  }
  chunks.push(document.virtualText.slice(end));
  const selectors = cssSelectors(chunks.join(''), document.language);
  templateSelectors.set(document, selectors);
  return selectors;
}

/** The editor can determine that work is needed without opening a TS project. */
export function stylesheetHasPartReceivers(text: string, language: Language) {
  return /::part\(/i.test(text) && !!cssSelectors(text, language).parts.length;
}

export function stylesheetVariable(
  text: string,
  language: Language,
  offset: number
) {
  const variable = cssSelectors(text, language).variables.find(({range}) =>
    includesOffset(range, offset)
  );
  if (variable)
    return {
      range: variable.range,
      prefix: text.slice(variable.range.start, offset),
    };
  return;
}
