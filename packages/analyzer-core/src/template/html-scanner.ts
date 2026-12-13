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
    if (tagName === 'textarea' || tagName === 'title') {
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
  markers: readonly string[]
): (HtmlAttributeValueContext | undefined)[] {
  const scanner = new HtmlScanner();
  const contexts: (HtmlAttributeValueContext | undefined)[] = [];
  let offset = 0;

  for (const marker of markers) {
    const markerStart = virtualText.indexOf(marker, offset);
    if (markerStart < 0) {
      contexts.push(undefined);
      continue;
    }

    scanner.write(virtualText.slice(offset, markerStart));
    contexts.push(scanner.attributeValueContext());
    scanner.write(marker);
    offset = markerStart + marker.length;
  }
  return contexts;
}

export function scanHtmlPropertyName(
  virtualText: string,
  position: number
): HtmlPropertyNameContext | undefined {
  const scanner = new HtmlScanner();
  scanner.write(virtualText.slice(0, position));
  return scanner.propertyNameContext();
}
