import type {TaggedTemplateTag} from '@ts7-lit-analyzer/cem-analyzer-ts7';

export type TemplateLanguage = 'html' | 'static-html' | 'css';

export interface TemplateTagOptions {
  htmlTemplateTags?: readonly string[];
  cssTemplateTags?: readonly string[];
}

const tagPattern =
  /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*(?:\.[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*)*$/u;

function tagSet(tags: readonly string[] = []) {
  if (!Array.isArray(tags))
    throw new TypeError('Template tags must be an array.');
  for (const tag of tags) {
    if (typeof tag !== 'string' || !tagPattern.test(tag))
      throw new TypeError('Expected a simple or dotted template tag name.');
  }

  return new Set(tags);
}

export class TemplateLanguages {
  private readonly html: Set<string>;
  private readonly css: Set<string>;

  constructor(options: TemplateTagOptions) {
    this.html = tagSet(options.htmlTemplateTags);
    this.css = tagSet(options.cssTemplateTags);
    for (const name of this.html) {
      if (this.css.has(name))
        throw new Error(
          `Template tag '${name}' cannot select both HTML and CSS.`
        );
    }
  }

  select({text, declaration}: TaggedTemplateTag): TemplateLanguage | undefined {
    if (this.css.has(text)) return 'css';
    const file = declaration?.fileName.replaceAll('\\', '/') ?? '';
    const packageName = declaration?.package?.name;
    if (packageName === 'lit-html' && declaration?.exportName === 'html') {
      return /\/static(?:\.d\.ts|\.js)$/.test(file) ? 'static-html' : 'html';
    }

    if (this.html.has(text)) return 'html';
    if (
      packageName === '@lit/reactive-element' &&
      declaration?.exportName === 'css' &&
      /\/css-tag(?:\.d\.ts|\.js)$/.test(file)
    )
      return 'css';
    return undefined;
  }
}
