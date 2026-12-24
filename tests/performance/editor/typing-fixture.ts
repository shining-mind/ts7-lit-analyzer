import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function typingFixture(workspace: string) {
  const pkg = join(workspace, 'node_modules', 'typing-elements');
  await mkdir(pkg);
  await writeFile(
    join(pkg, 'package.json'),
    JSON.stringify({
      name: 'typing-elements',
      type: 'module',
      version: '1.0.0',
      exports: {types: './index.d.ts', default: './index.js'},
    })
  );
  const exports = [];
  for (let i = 0; i < 80; i++) {
    const name = i ? 'Card' + i : 'Button';
    const tag = i ? 'x-card-' + i : 'x-button';
    exports.push(`export { ${name} } from './${name}.js';`);
    await writeFile(
      join(pkg, name + '.d.ts'),
      `import {LitElement} from 'lit';
/** @fires {Event} ready */
export declare class ${name} extends LitElement { count: number; active: boolean }
declare global { interface HTMLElementTagNameMap { '${tag}': ${name} } }`
    );
    await writeFile(
      join(pkg, name + '.js'),
      `import {LitElement} from 'lit';
export class ${name} extends LitElement {
  static properties = { count: {attribute: 'item-count', type: Number}, active: {type: Boolean} };
}`
    );
  }
  for (const file of ['index.d.ts', 'index.js'])
    await writeFile(join(pkg, file), exports.join('\n'));
  await writeFile(
    join(workspace, 'a.ts'),
    [
      "import {html, LitElement} from 'lit';",
      "import 'typing-elements';",
      'export class Demo extends LitElement {',
      '  static properties = {expanded: {type: Boolean}};',
      '  expanded = false; expandedUntilDismissed = false;',
      '  render(){return html`<x-button  .count=${\'bad\'} @ready=${() => {}}></x-button><x-card-1></x-card-1><x-card-2 item-count="123" ?active=${true}></x-card-2><x-demo .expanded=${this.expandedUntilDismissed}></x-demo>`;}',
      '  /** @attr caption - A caption. */',
      "  caption = '';",
      "  reset(): void { if (this.expanded) this.caption = ''; }",
      '  private select() { if (this.caption) return 1; return 0; }',
      '  clear(): void { this.reset(); }',
      '}',
      "declare global { interface HTMLElementTagNameMap { 'x-demo': Demo } }",
    ].join('\n')
  );
  return ['a.ts'];
}
