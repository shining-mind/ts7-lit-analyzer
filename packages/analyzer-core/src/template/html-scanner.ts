import type {LitElementRecord} from './lit-document.js';
import type {SourceMapping} from './source-map.js';

export interface HtmlAttributeValueContext {
  startTagStart: number;
  tagName: string;
  name: string;
  nameStart: number;
  valueStart: number;
  quote?: string;
}

export interface HtmlPropertyNameContext {
  startTagStart: number;
  tagName: string;
  attributeNames: readonly string[];
}

export interface MarkupToken {
  kind: 'tag' | 'binding' | 'value';
  tagName: string;
  startTagStart: number;
  start: number;
  end: number;
  name: string;
  modifier: string;
  quote?: string;
  missingClosingQuote?: true;
  assigned: readonly string[];
}

type HtmlState =
  | 'text'
  | 'comment'
  | 'declaration'
  | 'ambiguous-tag'
  | 'tag-name'
  | 'end-tag'
  | 'raw-end-tag'
  | 'rcdata'
  | 'rawtext'
  | 'before-attribute'
  | 'attribute-name'
  | 'after-attribute-name'
  | 'before-value'
  | 'quoted-value'
  | 'unquoted-value';

function isHtmlSpace(character: string): boolean {
  return (
    character === ' ' ||
    character === '\t' ||
    character === '\n' ||
    character === '\f' ||
    character === '\r'
  );
}

export class HtmlScanner {
  private state: HtmlState = 'text';
  private position = 0;
  private startTagStart = -1;
  private tagName = '';
  private rawTextTagName = '';
  private rawTextState: 'rcdata' | 'rawtext' = 'rawtext';
  private rawEndIndex = 0;
  private attributeName = '';
  private attributeNameStart = -1;
  private attributeValueStart = -1;
  private attributeNames: string[] = [];
  private quote: string | undefined;
  private selfClosing = false;

  private readonly elements: readonly LitElementRecord[] | undefined;
  private svgTitles?: Set<number>;

  constructor(elements?: readonly LitElementRecord[]) {
    this.elements = elements;
  }

  private isSvgTitle() {
    if (!this.elements) {
      return false;
    }

    this.svgTitles ??= new Set(
      this.elements
        .filter((item) => item.namespace === 'svg' && item.tagName === 'title')
        .map((item) => item.startTagRange.start)
    );
    return this.svgTitles.has(this.startTagStart);
  }

  write(text: string): void {
    for (let index = 0; index < text.length; index++) {
      this.writeCharacter(text[index]!, text.slice(index + 1));
    }
  }

  attributeValueContext(): HtmlAttributeValueContext | undefined {
    if (
      this.state !== 'before-value' &&
      this.state !== 'quoted-value' &&
      this.state !== 'unquoted-value'
    ) {
      return undefined;
    }

    return {
      startTagStart: this.startTagStart,
      tagName: this.tagName,
      name: this.attributeName,
      nameStart: this.attributeNameStart,
      valueStart:
        this.state === 'before-value'
          ? this.position
          : this.attributeValueStart,
      ...(this.quote ? {quote: this.quote} : {}),
    };
  }

  /** Scan to the cursor with full lookahead so a partial delimiter stays in context. */
  tokenAt(
    text: string,
    position: number,
    recoverValue = false
  ): MarkupToken | undefined {
    for (let index = 0; index < position; index++) {
      this.writeCharacter(text[index]!, text.slice(index + 1));
    }

    const suffix = text.slice(position);
    if (
      this.state === 'tag-name' ||
      (this.state === 'ambiguous-tag' && position === this.startTagStart + 1) ||
      (this.state === 'text' &&
        text[position - 1] === '<' &&
        !/^[!?/]/.test(suffix)) ||
      (this.state === 'end-tag' &&
        this.startTagStart >= 0 &&
        text.startsWith('</', this.startTagStart) &&
        /^<\/[\w:-]*$/.test(text.slice(this.startTagStart, position)))
    ) {
      const start =
        this.state === 'text'
          ? position
          : this.startTagStart + (this.state === 'end-tag' ? 2 : 1);
      const end = position + (/^[\w.:-]*/.exec(suffix)?.[0].length ?? 0);
      const name = text.slice(start, end).toLowerCase();
      return {
        kind: 'tag',
        tagName: name,
        startTagStart:
          this.state === 'text' ? position - 1 : this.startTagStart,
        start,
        end,
        name,
        modifier: '',
        assigned: [],
      };
    }
    const value = this.attributeValueContext();
    if (value) {
      if (/^[.?@]/.test(value.name)) {
        return;
      }
      // In an incomplete start tag, the next quote can belong to a
      // different attribute. At a line boundary only the prefix is a
      // candidate. The edit projection must prove the neighboring token.
      const missingClosingQuote =
        recoverValue &&
        !!value.quote &&
        /^[\t\f ]*[\r\n]/.test(suffix) &&
        /^[\p{L}\d_:$.-]*$/u.test(text.slice(value.valueStart, position));
      const stop = missingClosingQuote
        ? 0
        : value.quote
          ? suffix.indexOf(value.quote)
          : suffix.search(/[\s>]|\/(?=>)/);
      if (stop < 0) return;
      const content = text.slice(value.valueStart, position + stop);
      if (
        // A missing closing quote can borrow the opening quote of the
        // next attribute or tag. Never replace across such a boundary.
        (value.quote &&
          !missingClosingQuote &&
          (/[<>]|\s[^\s=]+\s*=/.test(content) ||
            !/^(?:$|\s|\/?>)/.test(suffix.slice(stop + 1)))) ||
        // In unquoted HTML '/>' retains the slash in the value and
        // non-ASCII whitespace is part of the token. Do not truncate it.
        (!value.quote &&
          (/["'<=`]/.test(content) ||
            !/^[\t\n\f\r >]/.test(suffix.slice(stop))))
      ) {
        return;
      }
      return {
        kind: 'value',
        tagName: value.tagName.toLowerCase(),
        name: value.name,
        modifier: '',
        startTagStart: value.startTagStart,
        start: value.valueStart,
        end: position + stop,
        assigned: [],
        ...(value.quote ? {quote: value.quote} : {}),
        ...(missingClosingQuote && {missingClosingQuote: true}),
      };
    }

    if (
      this.state !== 'attribute-name' &&
      this.state !== 'before-attribute' &&
      this.state !== 'after-attribute-name'
    ) {
      return;
    }
    const start =
      this.state === 'attribute-name' ? this.attributeNameStart : position;
    const end = position + (/^[^\s=/<>]*/.exec(suffix)?.[0].length ?? 0);
    const raw = text.slice(start, end);
    const modifier = /^[.@?]/.exec(raw)?.[0] ?? '';
    const name = raw.slice(modifier.length);
    const tagName = this.tagName.toLowerCase();
    const startTagStart = this.startTagStart;
    const editing = this.state === 'attribute-name' || end > position;
    const index =
      this.attributeNames.length +
      (this.state !== 'attribute-name' && this.attributeName ? 1 : 0);
    for (let offset = position; offset < text.length; offset++) {
      if (text[offset] === '<' && !this.quote) {
        break;
      }

      this.writeCharacter(text[offset]!, text.slice(offset + 1));
      if (text[offset] === '>' && !this.attributeValueContext()) {
        break;
      }
    }
    const assigned = [...this.attributeNames];
    if (this.attributeName) {
      assigned.push(this.attributeName);
    }
    if (editing) {
      assigned.splice(index, 1);
    }
    return {
      kind: 'binding',
      tagName,
      startTagStart,
      start: start + modifier.length,
      end,
      name,
      modifier,
      assigned,
    };
  }

  propertyNameContext(): HtmlPropertyNameContext | undefined {
    if (
      this.state !== 'attribute-name' ||
      !this.attributeName.startsWith('.')
    ) {
      return undefined;
    }
    return {
      startTagStart: this.startTagStart,
      tagName: this.tagName,
      attributeNames: [
        ...new Set([...this.attributeNames, this.attributeName]),
      ],
    };
  }

  private writeCharacter(character: string, next: string): void {
    const position = this.position++;
    switch (this.state) {
      case 'text':
        this.writeText(character, next, position);
        break;
      case 'comment':
        if (character === '-' && next.startsWith('->')) {
          this.state = 'end-tag';
        }
        break;
      case 'declaration':
      case 'end-tag':
        if (character === '>') {
          this.state = 'text';
        }
        break;
      case 'rcdata':
      case 'rawtext':
        this.writeRawText(character, next);
        break;
      case 'raw-end-tag':
        this.writeRawEndTag(character, next);
        break;
      case 'ambiguous-tag':
        if (character === '>' || !/\s/.test(character)) {
          if (['.', '?', '@'].includes(character)) {
            this.startAttribute(character, position);
          } else {
            this.state = 'text';
          }
        }
        break;
      case 'tag-name':
        if (character === '>') {
          this.closeStartTag();
        } else if (character === '/') {
          this.selfClosing = true;
          this.state = 'before-attribute';
        } else if (/\s/.test(character)) {
          this.state = 'before-attribute';
        } else {
          this.tagName += character;
        }
        break;
      case 'before-attribute':
        if (character === '>') {
          this.closeStartTag();
        } else if (character === '/') {
          this.selfClosing = true;
        } else if (!/\s/.test(character)) {
          this.startAttribute(character, position);
        }
        break;
      case 'attribute-name':
        if (character === '=') {
          this.state = 'before-value';
        } else if (/\s/.test(character)) {
          this.state = 'after-attribute-name';
        } else if (character === '>') {
          this.closeStartTag();
        } else if (character === '/') {
          this.selfClosing = true;
          this.state = 'before-attribute';
        } else {
          this.attributeName += character;
        }
        break;
      case 'after-attribute-name':
        if (character === '=') {
          this.state = 'before-value';
        } else if (character === '>') {
          this.closeStartTag();
        } else if (character === '/') {
          this.selfClosing = true;
          this.state = 'before-attribute';
        } else if (!/\s/.test(character)) {
          this.startAttribute(character, position);
        }
        break;
      case 'before-value':
        if (character === '"' || character === "'") {
          this.quote = character;
          this.attributeValueStart = position + 1;
          this.state = 'quoted-value';
        } else if (character === '>') {
          this.closeStartTag();
        } else if (!/\s/.test(character)) {
          this.attributeValueStart = position;
          this.state = 'unquoted-value';
        }
        break;
      case 'quoted-value':
        if (character === this.quote) {
          this.state = 'before-attribute';
          this.quote = undefined;
        }
        break;
      case 'unquoted-value':
        if (/\s/.test(character)) {
          this.state = 'before-attribute';
        } else if (character === '>') {
          this.closeStartTag();
        } else if (character === '/' && next.startsWith('>')) {
          this.selfClosing = true;
          this.state = 'before-attribute';
        }
        break;
    }
  }

  private writeText(character: string, next: string, position: number): void {
    if (character !== '<') return;

    if (next.startsWith('!--')) {
      this.state = 'comment';
    } else if (next.startsWith('!')) {
      this.state = 'declaration';
    } else if (next.startsWith('/')) {
      this.startTagStart = position;
      this.state = 'end-tag';
    } else if (/^[A-Za-z]/.test(next)) {
      this.state = 'tag-name';
      this.startTagStart = position;
      this.tagName = '';
      this.attributeName = '';
      this.attributeNames = [];
      this.selfClosing = false;
    } else if (/^\s/.test(next)) {
      this.state = 'ambiguous-tag';
      this.startTagStart = position;
      this.tagName = '';
      this.attributeName = '';
      this.attributeNames = [];
      this.selfClosing = false;
    }
  }

  private writeRawText(character: string, next: string): void {
    if (character === '<' && next.startsWith('/')) {
      this.rawEndIndex = 0;
      this.state = 'raw-end-tag';
    }
  }

  private writeRawEndTag(character: string, next: string): void {
    const expected = `/${this.rawTextTagName}`;
    if (this.rawEndIndex < expected.length) {
      if (character.toLowerCase() === expected[this.rawEndIndex]) {
        this.rawEndIndex++;
      } else {
        this.resumeRawText(character, next);
      }
      return;
    }

    if (character === '>') {
      this.state = 'text';
    } else if (character === '/' || isHtmlSpace(character)) {
      this.state = 'end-tag';
    } else {
      this.resumeRawText(character, next);
    }
  }

  private resumeRawText(character: string, next: string): void {
    this.state = this.rawTextState;
    this.writeRawText(character, next);
  }

  private closeStartTag(): void {
    if (this.selfClosing) {
      this.state = 'text';
      return;
    }

    const tagName = this.tagName.toLowerCase();
    if (tagName === 'textarea' || (tagName === 'title' && !this.isSvgTitle())) {
      this.rawTextState = 'rcdata';
      this.rawTextTagName = tagName;
      this.state = 'rcdata';
    } else if (tagName === 'style' || tagName === 'script') {
      this.rawTextState = 'rawtext';
      this.rawTextTagName = tagName;
      this.state = 'rawtext';
    } else {
      this.state = 'text';
    }
  }

  private startAttribute(character: string, position: number): void {
    if (this.attributeName) {
      this.attributeNames.push(this.attributeName);
    }
    this.attributeName = character;
    this.attributeNameStart = position;
    this.attributeValueStart = -1;
    this.quote = undefined;
    this.state = 'attribute-name';
  }
}

export function scanHtmlAttributeValues(
  virtualText: string,
  interpolations: readonly SourceMapping[],
  elements: readonly LitElementRecord[]
): (HtmlAttributeValueContext | undefined)[] {
  const scanner = new HtmlScanner(elements);
  const contexts: (HtmlAttributeValueContext | undefined)[] = [];
  let offset = 0;

  for (const {
    virtualRange: {start, end},
    expressionIndex,
  } of interpolations) {
    scanner.write(virtualText.slice(offset, start));
    contexts[expressionIndex!] = scanner.attributeValueContext();
    scanner.write(virtualText.slice(start, end));
    offset = end;
  }
  return contexts;
}

export function scanHtmlPropertyName(
  virtualText: string,
  position: number,
  elements: readonly LitElementRecord[]
): HtmlPropertyNameContext | undefined {
  const scanner = new HtmlScanner(elements);
  scanner.write(virtualText.slice(0, position));
  return scanner.propertyNameContext();
}
