import {resolve} from 'node:path';

export const componentCount = 500;

export function largeProject() {
  const currentDirectory = resolve('tests/fixtures/webcomponents');
  const files = Array.from({length: componentCount}, (_, index) => ({
    fileName: resolve(currentDirectory, 'src/card-' + index + '.ts'),
    text: [
      "import {LitElement, html} from 'lit';",
      'export class Card' + index + ' extends LitElement {',
      '  count = 0;',
      '  render() { return html`<span>${this.count}</span>`; }',
      '}',
      "customElements.define('perf-card-" + index + "', Card" + index + ');',
    ].join('\n'),
  }));

  const fileName = resolve(currentDirectory, 'src/dashboard.ts');
  const text = [
    "import {html} from 'lit';",
    "import '@material/web/all.js';",
    ...files.map((_, index) => "import './card-" + index + ".js';"),
    'export const page = html`<perf-card-' +
      (componentCount - 1) +
      " .count=${'bad'}></perf-card-" +
      (componentCount - 1) +
      '>`;',
  ].join('\n');

  return {
    fileName,
    text,
    options: {
      mode: 'standalone' as const,
      eagerness: 'lazy' as const,
      currentDirectory,
      rootFiles: [fileName],
      files: [...files, {fileName, text}],
    },
  };
}
