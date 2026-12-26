import type {AttributeTarget} from './targets.js';

export interface HtmlAttribute {
  readonly name: string;
  /** Omit for unrestricted text, or use v for HTML boolean presence. */
  readonly values?: readonly string[] | 'v';
}

export interface HtmlScope {
  /** Omit the tag for global names. */
  readonly tag?: string;
  readonly events?: readonly string[];
  readonly attributes?: readonly HtmlAttribute[];
}

interface Scope {
  events: Set<string>;
  attributes: Map<string, HtmlAttributeEvidence>;
}

function merge(
  a: HtmlAttributeEvidence,
  b: HtmlAttributeEvidence
): HtmlAttributeEvidence {
  if (a.keywords && b.keywords) {
    return {...a, keywords: a.keywords.union(b.keywords)};
  }
  if (a.conversion === 'Boolean' && b.conversion === 'Boolean') return a;
  return {kind: 'known', name: a.name, conversion: 'String'};
}

/** Copy the caller's data once. These constraints never enter the registry. */
export class HtmlVocabulary {
  private readonly scopes = new Map<string, Scope>();

  constructor(input: readonly HtmlScope[]) {
    for (const {tag, attributes, events} of input) {
      const key = tag?.toLowerCase() ?? '';
      const scope: Scope = this.scopes.get(key) ?? {
        events: new Set(),
        attributes: new Map(),
      };
      this.scopes.set(key, scope);
      for (const event of events ?? []) scope.events.add(event);
      for (const {name, values} of attributes ?? []) {
        const id = name.toLowerCase();
        if (id.startsWith('on') && id.length > 2) scope.events.add(id.slice(2));
        const target: HtmlAttributeEvidence = {
          kind: 'known',
          name: id,
          conversion: values === 'v' ? 'Boolean' : 'String',
        };
        if (values && values !== 'v') {
          target.keywords = new Set(values);
        }
        const previous = scope.attributes.get(id);
        scope.attributes.set(id, previous ? merge(previous, target) : target);
      }
    }
  }

  hasTag(tag: string) {
    return this.scopes.has(tag.toLowerCase());
  }

  hasEvent(tag: string, name: string) {
    return (
      this.scopes.get('')?.events.has(name) ||
      this.scopes.get(tag.toLowerCase())?.events.has(name)
    );
  }

  attribute(tag: string, name: string) {
    const global = this.scopes.get('')?.attributes.get(name);
    const local = this.scopes.get(tag.toLowerCase())?.attributes.get(name);
    return global && local ? merge(global, local) : (global ?? local);
  }

  attributes(tag: string) {
    const names = new Set([
      ...(this.scopes.get('')?.attributes.keys() ?? []),
      ...(this.scopes.get(tag.toLowerCase())?.attributes.keys() ?? []),
    ]);
    return [...names].map((name) => this.attribute(tag, name)!);
  }

  events(tag: string) {
    return new Set([
      ...(this.scopes.get('')?.events ?? []),
      ...(this.scopes.get(tag.toLowerCase())?.events ?? []),
    ]);
  }

  tags(): readonly HtmlTagEvidence[] {
    return [...this.scopes.keys()].filter(Boolean).map((name) => ({name}));
  }
}

export interface HtmlAttributeEvidence extends AttributeTarget {
  readonly name: string;
  readonly description?: string;
  readonly boolean?: boolean;
  readonly propertyName?: string;
  readonly choices?: ReadonlySet<string>;
}

export interface HtmlTagEvidence {
  readonly name: string;
  readonly description?: string;
}

export interface BuiltInHtmlVocabulary {
  tags(): readonly HtmlTagEvidence[];
  tag(tag: string): HtmlTagEvidence | undefined;
  attribute(tag: string, name: string): HtmlAttributeEvidence | undefined;
  attributes(tag: string): readonly HtmlAttributeEvidence[];
  hasEvent(tag: string, name: string): boolean;
  event(
    tag: string,
    name: string
  ): {name: string; description?: string} | undefined;
}

const nativeBooleans = new Set(
  'allowfullscreen async autofocus autoplay checked controls default defer disabled formnovalidate hidden inert ismap itemscope loop multiple muted nomodule novalidate open playsinline readonly required reversed selected'.split(
    ' '
  )
);
const nativeNumeric = new Set(
  'cols colspan height maxlength minlength rows rowspan size span start tabindex width'.split(
    ' '
  )
);
const nativeReflections = new Map(
  Object.entries({
    readonly: 'readOnly',
    maxlength: 'maxLength',
    minlength: 'minLength',
    for: 'htmlFor',
    tabindex: 'tabIndex',
    rowspan: 'rowSpan',
    colspan: 'colSpan',
    formnovalidate: 'formNoValidate',
    novalidate: 'noValidate',
    acceptcharset: 'acceptCharset',
    playsinline: 'playsInline',
    allowfullscreen: 'allowFullscreen',
  })
);
const nativeKeywords = new Map<string, ReadonlySet<string>>([
  [
    'input.type',
    new Set(
      'button checkbox color date datetime-local email file hidden image month number password radio range reset search submit tel text time url week'.split(
        ' '
      )
    ),
  ],
  ['button.type', new Set(['button', 'reset', 'submit'])],
  ['textarea.wrap', new Set(['hard', 'soft'])],
  ['dir', new Set(['auto', 'ltr', 'rtl'])],
  ['translate', new Set(['', 'yes', 'no'])],
  ['contenteditable', new Set(['', 'true', 'false', 'plaintext-only'])],
  ['spellcheck', new Set(['', 'true', 'false'])],
  ['draggable', new Set(['true', 'false'])],
]);

let builtIn: Promise<BuiltInHtmlVocabulary> | undefined;

export function nativeAttributeEvidence(
  tag: string,
  name: string
): HtmlAttributeEvidence {
  const key = tag.toLowerCase();
  const id = name.toLowerCase();
  const keywords = nativeKeywords.get(id) ?? nativeKeywords.get(`${key}.${id}`);
  const propertyName = nativeReflections.get(id);
  return {
    kind: 'known',
    name: id,
    ...(propertyName !== undefined && {propertyName}),
    acceptsBooleanText:
      id.startsWith('aria-') ||
      ['contenteditable', 'spellcheck', 'draggable'].includes(id),
    conversion: nativeBooleans.has(id)
      ? 'Boolean'
      : nativeNumeric.has(id)
        ? 'Number'
        : 'String',
    ...(keywords && {keywords, asciiCaseInsensitive: true}),
  };
}

export function builtInHtmlVocabulary() {
  return (builtIn ??= loadBuiltInHtmlVocabulary());
}

async function loadBuiltInHtmlVocabulary(): Promise<BuiltInHtmlVocabulary> {
  const {tags, globals} = await import('../html-data.js');
  const tagEvidence = new Map<string, HtmlTagEvidence>();
  const local = new Map<string, Map<string, HtmlAttributeEvidence>>();
  const global = new Map<string, HtmlAttributeEvidence>();
  const merged = new Map<string, readonly HtmlAttributeEvidence[]>();

  function evidence(
    tag: string,
    [name, description, boolean, values]: [string, string, boolean, string[]]
  ): HtmlAttributeEvidence {
    return {
      ...nativeAttributeEvidence(tag, name),
      description,
      boolean,
      ...(values.length && {choices: new Set(values)}),
    };
  }

  for (const attribute of globals) {
    global.set(attribute[0], evidence('', attribute));
  }

  for (const [name, description, attributes] of tags) {
    tagEvidence.set(name, {name, description});
    local.set(
      name,
      new Map(
        attributes.map((attribute) => [attribute[0], evidence(name, attribute)])
      )
    );
  }

  function attribute(tag: string, name: string) {
    const key = tag.toLowerCase();
    const id = name.toLowerCase();
    return local.get(key)?.get(id) ?? global.get(id);
  }

  const globalAttributes = Object.freeze([...global.values()]);

  return Object.freeze({
    tags: () => Object.freeze([...tagEvidence.values()]),
    tag: (tag: string) => tagEvidence.get(tag.toLowerCase()),
    attribute,
    attributes(tag: string) {
      const key = tag.toLowerCase();
      const scoped = local.get(key);
      if (!scoped) return globalAttributes;

      let attributes = merged.get(key);
      if (!attributes) {
        attributes = Object.freeze([
          ...new Map([...global, ...scoped]).values(),
        ]);
        merged.set(key, attributes);
      }

      return attributes;
    },
    hasEvent(tag: string, name: string) {
      return name === name.toLowerCase() && !!attribute(tag, 'on' + name);
    },
    event(tag: string, name: string) {
      if (name !== name.toLowerCase()) return;
      const target = attribute(tag, 'on' + name);
      return (
        target && {
          name,
          ...(target.description && {description: target.description}),
        }
      );
    },
  });
}
