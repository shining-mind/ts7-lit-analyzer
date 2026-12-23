import type {TaggedTemplateTag} from '@ts7-lit-analyzer/cem-analyzer-ts7';

export type TemplateLanguage =
  'html' | 'static-html' | 'svg' | 'static-svg' | 'css' | 'scss';

export interface TemplateTagOptions {
  htmlTemplateTags?: readonly string[];
  cssTemplateTags?: readonly string[];
  scssTemplateTags?: readonly string[];
}

const tagPattern =
  /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*(?:\.[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*)*$/u;

function tagSet(
  option: keyof TemplateTagOptions,
  tags: readonly string[] = []
) {
  if (!Array.isArray(tags))
    throw new TypeError(option + ' must be an array of template tags.');
  for (const tag of tags) {
    if (typeof tag !== 'string' || !tagPattern.test(tag))
      throw new TypeError(
        option + ' expects simple or dotted template tag names.'
      );
  }

  return new Set(tags);
}

export class TemplateLanguages {
  private readonly html: Set<string>;
  private readonly css: Set<string>;
  private readonly scss: Set<string>;

  constructor(options: TemplateTagOptions) {
    this.html = tagSet('htmlTemplateTags', options.htmlTemplateTags);
    this.css = tagSet('cssTemplateTags', options.cssTemplateTags);
    this.scss = tagSet('scssTemplateTags', options.scssTemplateTags);
    for (const name of [...this.html, ...this.css]) {
      if ((this.html.has(name) && this.css.has(name)) || this.scss.has(name))
        throw new Error(
          `Template tag '${name}' overlaps in htmlTemplateTags, cssTemplateTags or scssTemplateTags.`
        );
    }
  }

  select({text, declaration}: TaggedTemplateTag): TemplateLanguage | undefined {
    if (this.scss.has(text)) return 'scss';
    if (this.css.has(text)) return 'css';
    const file = declaration?.fileName.replaceAll('\\', '/') ?? '';
    const packageName = declaration?.package?.name;
    if (packageName === 'lit-html' && declaration?.exportName === 'html') {
      return /\/static(?:\.d\.ts|\.js)$/.test(file) ? 'static-html' : 'html';
    }

    if (this.html.has(text)) return 'html';
    if (packageName === 'lit-html' && declaration?.exportName === 'svg') {
      return /\/static(?:\.d\.ts|\.js)$/.test(file) ? 'static-svg' : 'svg';
    }

    if (
      packageName === '@lit/reactive-element' &&
      declaration?.exportName === 'css' &&
      /\/css-tag(?:\.d\.ts|\.js)$/.test(file)
    )
      return 'css';
    return undefined;
  }
}
