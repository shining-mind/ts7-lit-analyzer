import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function discoveryFixture(workspace: string) {
  const sources = {
    'elements.ts': [
      'export class Button extends HTMLElement {count = 0;}',
      'export class Input extends HTMLElement {count = 0;}',
      'export class Table extends HTMLElement {count = 0;}',
    ],
    'register.ts': [
      "import {Button, Input, Table} from './elements.js';",
      "customElements.define('x-button', Button);",
      "customElements.define('x-input', Input);",
      "customElements.define('x-table', Table);",
    ],
    'a.ts': [
      "import {html} from 'lit';",
      "html`<x-button .count=${'bad'}></x-button><x-input .count=${1}></x-input>`;",
    ],
    'b.ts': [
      "import {html} from 'lit';",
      "html`<x-table .count=${'two'}></x-table><x-button .count=${1}></x-button>`;",
    ],
  };

  for (const [file, lines] of Object.entries(sources)) {
    await writeFile(join(workspace, file), lines.join('\n'));
  }

  return Object.keys(sources);
}
