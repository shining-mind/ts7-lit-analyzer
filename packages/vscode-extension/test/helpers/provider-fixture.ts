import {discoveryFixture} from './discovery-fixture.js';
import {copyFile, mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';

export async function createFixture(root: string) {
  await discoveryFixture(root);
  const repository = resolve(import.meta.dirname, '../../../..');
  const inputs = join(
    repository,
    'tests/fixtures/reference/apps/playground/inputs'
  );
  // Keep the component in a separate referenced project throughout the edit and restart tests.
  await copyFile(join(root, 'counter.ts'), join(root, 'lib/element.ts'));
  await writeFile(
    join(root, 'app.ts'),
    [
      "import {html} from 'lit';",
      "import './lib/element.js';",
      "html`<x-counter .count=${'bad'}></x-counter>`;",
      'html`<x-counter .count=${1}></x-counter>`;',
    ].join('\n')
  );
  const intervals = join(root, 'intervals');
  await mkdir(intervals);
  await copyFile(join(root, 'app.ts'), join(intervals, 'consumer.ts'));
  await mkdir(join(intervals, 'lib'));
  await copyFile(join(root, 'counter.ts'), join(intervals, 'lib/element.ts'));
  await writeFile(
    join(intervals, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {target: 'ESNext', module: 'NodeNext'},
      files: ['consumer.ts'],
    })
  );
  await mkdir(join(root, 'src'));
  await writeFile(
    join(root, 'registration.ts'),
    "export class Separate extends HTMLElement { readOnly = false; }\ncustomElements.define('x-separate', Separate);"
  );
  await writeFile(
    join(root, 'recovery.ts'),
    [
      "import {html} from 'lit';",
      "import {html as view,literal} from 'lit/static-html.js';",
      'const tag = literal`x-separate`;',
      "view`<${tag} .readOnly=${'bad'}></${tag}>`;",
      "html`<x-separate .readOnly=${'other'}></x-separate>`;",
      'html`<style>.a {width:${1}px}</style>😀${1 +',
      '  2}<x-separate .readO`;',
    ].join('\r\n')
  );
  await writeFile(
    join(root, 'unimported.ts'),
    [
      "import {html} from 'lit';",
      "html`<x-separate .readOnly=${'bad'}></x-separate>`;",
      'html`<x-separate .readO`;',
    ].join('\n')
  );

  for (const name of ['counter-element.ts', 'incompatible-type-binding.ts']) {
    await copyFile(join(inputs, 'src', name), join(root, 'src', name));
  }
  const template = await readFile(
    join(root, 'src/incompatible-type-binding.ts'),
    'utf8'
  );
  for (const [tag, source] of [
    [
      'decorated-counter',
      `import {LitElement} from 'lit';
import {customElement} from 'lit/decorators.js';
@customElement('decorated-counter')
export class Decorated extends LitElement { count: number = 1; }`,
    ],
    [
      'mapped-counter',
      `export class Mapped extends HTMLElement { count: number = 1; }
declare global {
  interface HTMLElementTagNameMap { 'mapped-counter': Mapped }
}`,
    ],
  ]) {
    await writeFile(join(root, 'src', tag + '.ts'), source);
    await writeFile(
      join(root, 'src', tag + '-consumer.ts'),
      template.replaceAll('counter-element', tag)
    );
  }

  await writeFile(
    join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'ESNext',
        module: 'NodeNext',
        types: [],
        plugins: [
          {name: 'ts7-lit-analyzer', scssTemplateTags: ['theme.sheet']},
        ],
      },
      include: ['*.ts', 'src/*.ts'],
      exclude: ['counter.ts'],
      references: [{path: './lib'}],
    })
  );
  await writeFile(
    join(root, 'base.ts'),
    [
      'export class Base extends HTMLElement {',
      '  /** Value from base. */',
      '  count = 0;',
      '  active = false;',
      '}',
    ].join('\r\n')
  );
  await writeFile(
    join(root, 'child.ts'),
    "import {Base} from './base.js';\nclass Child extends Base {}\ncustomElements.define('x-child',Child);"
  );
  await writeFile(
    join(root, 'native.ts'),
    [
      "import {html} from 'lit';",
      'type HTMLElementTagNameMap = {input:never};',
      'const values = new Set(["ok"]);',
      'html`<div .textContent=${null}>${values}</div><div .textContent=${42}></div><input .value=${42}>`;',
      'declare global { interface HTMLInputElement { extra:number; readonly frozen:string; get variant():number; set variant(v:string); } }',
      "class Native extends HTMLElement {} customElements.define('x-native',Native);",
      "class Override extends HTMLElement { override popover:any=0; } customElements.define('x-override',Override);",
      "html`<input .extra=${'bad'} .frozen=${1} .variant=${1}><input .variant=${'ok'}><x-native .popover=${1}></x-native><x-override .popover=${1}></x-override>`;",
    ].join('\n')
  );
  for (const name of ['alpha', 'beta']) {
    // Keep creation and the first observed edit at distinct paths on macOS.
    const folder = join(root, name + '.prepared');
    await mkdir(folder);
    const plugins = [{name: 'ts7-lit-analyzer', strict: name === 'alpha'}];
    await writeFile(
      join(folder, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {plugins, types: []},
        files: name === 'alpha' ? ['card.ts', 'vector.ts'] : ['card.ts'],
      })
    );
    await writeFile(
      join(folder, 'card.ts'),
      [
        '/** @csspart ' + name + ' - Local part */',
        'export class Card extends HTMLElement {}',
        "customElements.define('x-local-card', Card);",
        '/** @csspart unrelated - Unused part */',
        'export class Other extends HTMLElement {}',
        "customElements.define('x-unused-card', Other);",
      ].join('\n')
    );
    if (name === 'alpha') {
      await writeFile(
        join(folder, 'vector.ts'),
        [
          "import {html, svg as icon} from 'lit';",
          'html`😀<svg viewBox="0 0 16 16"><path d="M1 1"/><circel/></svg>`;',
          'icon`<circle cx="8" .id=${42}/>`;',
          'html`<svg>${icon`<path d="M1 1L4 4" stroke-opacity=${0.5}></path>`}</svg>`;',
        ].join('\r\n')
      );
    }

    for (const language of ['css', 'scss']) {
      await writeFile(
        join(folder, 'card.' + language),
        'x-local-card::part(missing) { color: red }'
      );
    }
    await writeFile(join(folder, 'variables.css'), ':root { color: var(--); }');
    await writeFile(
      join(folder, 'custom-elements.json'),
      JSON.stringify({
        schemaVersion: '1.0.0',
        modules: [
          {
            kind: 'javascript-module',
            path: 'card.js',
            declarations: [
              {
                kind: 'class',
                name: 'Card',
                cssProperties: [{name: '--local-accent'}],
              },
            ],
          },
        ],
      })
    );

    await rename(folder, join(root, name));
  }
  await writeFile(
    join(root, 'style-card.ts'),
    [
      '/** Style card.',
      ' * @csspart heading - Heading text',
      ' * @cssprop --accent - Accent color',
      ' */',
      'export class StyleCard extends HTMLElement {}',
      "customElements.define('x-style-card', StyleCard);",
    ].join('\n')
  );
  await writeFile(
    join(root, 'styles.ts'),
    [
      "import {html, css} from 'lit';",
      'declare const theme: {sheet: typeof css};',
      'css`/* 😀 */ x-style-card::part(heading) { color: var(--accent); width: ${12}px; typo-css: red }`;',
      'html`<style>x-style-card { color: #123456; backg: none }</style>`;',
      'theme.sheet`$ink: #abcdef; a { color: $ink; }`;',
      'css`x-style-card::part(he`;',
    ].join('\r\n')
  );
  await writeFile(
    join(root, 'levels.ts'),
    [
      "import {html} from 'lit';",
      'html`😀<!-- @ts-ignore --><input .value=${3}><input .value=${1}><section>`;',
    ].join('\r\n')
  );
  await writeFile(
    join(root, 'mixed.ts'),
    [
      "\ufeffimport {html} from 'lit';",
      "import './child.js';",
      "html`😀<x-child .count=${'bad'} @bad=${123} title=${42}></x-child><input ?disabled=${'bad'}>`;",
    ].join('\r\n')
  );
  await writeFile(
    join(root, 'unknown.ts'),
    "import {html} from 'lit';\nhtml`<missing-element .count=${123}></missing-element>`;"
  );
  await writeFile(join(root, 'plain.txt'), 'html`<x-child .count=${true}>`');
  await writeFile(
    join(root, 'partial.ts'),
    [
      "import {html} from 'lit';",
      "import './child.js';",
      'html`<x-child .count=${1}></x-child><x-child .active=${true} .co`;',
    ].join('\n')
  );
}
