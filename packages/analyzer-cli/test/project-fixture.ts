import {createTestProject} from '../../../tests/project-builder.js';
import type {TestContext} from 'vitest';

export const tag = "import {html} from 'lit-html';\nimport 'counter';\n";
export const valid = 'html`<counter-element .count=${1}></counter-element>`;';
export const component = 'node_modules/counter/index.ts';

export function fixture(t: TestContext, sources: Record<string, string>) {
  const {root, write} = createTestProject(t.onTestFinished);

  const files = {
    'package.json': '{"type":"module"}',
    'tsconfig.json':
      '{"compilerOptions":{"module":"NodeNext","strict":true},"include":["views"]}',
    'node_modules/lit-html/package.json':
      '{"name":"lit-html","types":"./index.d.ts"}',
    'node_modules/lit-html/index.d.ts':
      'export declare function html(strings: TemplateStringsArray, ...values: unknown[]): unknown;',
    'node_modules/counter/package.json':
      '{"name":"counter","types":"./index.ts"}',
    [component]:
      "export class Counter extends HTMLElement { count = 0; active = false; }\ncustomElements.define('counter-element', Counter);",
    ...sources,
  };

  for (const [file, text] of Object.entries(files)) {
    write(file, text);
  }

  return root;
}
