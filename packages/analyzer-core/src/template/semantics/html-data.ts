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
  attributes: Map<string, AttributeTarget>;
}

function merge(a: AttributeTarget, b: AttributeTarget): AttributeTarget {
  if (a.keywords && b.keywords) {
    return {...a, keywords: a.keywords.union(b.keywords)};
  }
  if (a.conversion === 'Boolean' && b.conversion === 'Boolean') return a;
  return {kind: 'known', conversion: 'String'};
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
        const target: AttributeTarget = {
          kind: 'known',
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
}
