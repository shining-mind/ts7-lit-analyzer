import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {vi, test} from 'vitest';
import {setImmediate} from 'node:timers/promises';
import {contextFor} from '../packages/analyzer-core/dist/project-context.js';
import {BindingContext} from '../packages/analyzer-core/dist/template/binding-context.js';

import {
  AnalysisCapability,
  capabilityStatus,
  createRegistrySession,
  createTemplateAnalysisSession,
  type DiscoveryOptions,
  type LazyRegistrySession,
  type RegistrySession,
} from '../packages/analyzer-core/dist/index.js';

const fixtureDirectory = fileURLToPath(
  new URL('fixtures/reference/apps/playground/inputs/', import.meta.url)
);

const compilerOptions = {
  strict: true,
  skipLibCheck: true,
};

function litPackageFiles() {
  return [
    {
      fileName: '/virtual/node_modules/lit/package.json',
      text: JSON.stringify({
        name: 'lit',
        type: 'module',
        exports: {
          '.': './index.d.ts',
          './static-html.js': './static-html.d.ts',
        },
      }),
    },
    {
      fileName: '/virtual/node_modules/lit/index.d.ts',
      text: "export {html} from 'lit-html';\n",
    },
    {
      fileName: '/virtual/node_modules/lit/static-html.d.ts',
      text: "export {html, literal, unsafeStatic} from 'lit-html/static.js';\n",
    },
    {
      fileName: '/virtual/node_modules/lit-html/package.json',
      text: JSON.stringify({
        name: 'lit-html',
        type: 'module',
        exports: {
          '.': './index.d.ts',
          './static.js': './static.d.ts',
        },
      }),
    },
    {
      fileName: '/virtual/node_modules/lit-html/index.d.ts',
      text: 'export declare const html: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;\n',
    },
    {
      fileName: '/virtual/node_modules/lit-html/static.d.ts',
      text: `
import {html as coreHtml} from './index.js';
export interface StaticValue { _$litStatic$: string; }
export declare const literal: (strings: TemplateStringsArray, ...values: unknown[]) => StaticValue;
export declare const unsafeStatic: (value: string) => StaticValue;
export declare const html: typeof coreHtml;
`,
    },
  ];
}

test('reference counter fixture produces an exact property diagnostic', async () => {
  const consumerFile = join(
    fixtureDirectory,
    'src/incompatible-type-binding.ts'
  );
  const counterFile = join(fixtureDirectory, 'src/counter-element.ts');
  const source = await readFile(consumerFile, 'utf8');
  const registry = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: fixtureDirectory,
    rootFiles: [consumerFile, counterFile],
    compilerOptions,
  });
  const session = createTemplateAnalysisSession(registry);

  try {
    const result = await session.analyzeFile(consumerFile);
    assert.equal(result.diagnostics.length, 1);
    const diagnostic = result.diagnostics[0]!;
    assert.equal(diagnostic.source, 'no-incompatible-type-binding');
    assert.equal(diagnostic.fileName, consumerFile);
    assert.equal(
      source.slice(diagnostic.range.start, diagnostic.range.end),
      'count'
    );
    assert.equal(
      diagnostic.range.start,
      source.indexOf('.count', source.indexOf('export const invalid')) + 1
    );
    assert.equal(diagnostic.sourceTypeText, '"bad"');
    assert.equal(diagnostic.targetTypeText, 'number');
    assert.equal(diagnostic.severity, 'error');
    assert.deepEqual(result.issues, []);
    assert.equal(session.current(), result);
  } finally {
    await registry.dispose();
  }
});

test('property analysis uses real union and explicit any types', async () => {
  const fileName = '/virtual/index.ts';
  const componentFile = '/virtual/counter.ts';
  const source = `
import {html} from 'lit';
import {html as staticHtml} from 'lit/static-html.js';
import './counter.js';
html\`<counter-element .count=\${2}></counter-element>\`;
html\`<counter-element .count=\${'bad'}></counter-element>\`;
html\`<counter-element .count="\${2}"></counter-element>\`;
html\`<counter-element .count='\${'bad'}'></counter-element>\`;
staticHtml\`<counter-element .count=\${2}></counter-element>\`;
staticHtml\`<counter-element .count=\${'bad'}></counter-element>\`;
html\`<counter-element .choice=\${'foo'}></counter-element>\`;
html\`<counter-element .choice=\${'baz'}></counter-element>\`;
html\`<counter-element .anything=\${'bad'}></counter-element>\`;
`;
  const files = [
    {fileName, text: source},
    {
      fileName: componentFile,
      text: `
export class CounterElement extends HTMLElement {
  count: number = 0;
  choice: 'foo' | 'bar' = 'foo';
  anything: any = '';
}
customElements.define('counter-element', CounterElement);
`,
    },
    {
      fileName: '/virtual/other.ts',
      text: `
export class OtherElement extends HTMLElement { value: string = ''; }
customElements.define('other-element', OtherElement);
`,
    },
    ...litPackageFiles(),
  ];
  const options: DiscoveryOptions = {
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName, componentFile, '/virtual/other.ts'],
    files,
    compilerOptions,
  };
  const registry = await createRegistrySession(options);
  const session = createTemplateAnalysisSession(registry);

  try {
    const result = await session.analyzeFile(fileName);
    assert.equal(result.diagnostics.length, 4);
    assert.deepEqual(
      result.diagnostics.map((diagnostic) => ({
        name: source.slice(diagnostic.range.start, diagnostic.range.end),
        sourceType: diagnostic.sourceTypeText,
        targetType: diagnostic.targetTypeText,
      })),
      [
        {name: 'count', sourceType: '"bad"', targetType: 'number'},
        {name: 'count', sourceType: '"bad"', targetType: 'number'},
        {name: 'count', sourceType: '"bad"', targetType: 'number'},
        {name: 'choice', sourceType: '"baz"', targetType: '"bar" | "foo"'},
      ]
    );
    assert.deepEqual(result.issues, []);
  } finally {
    await registry.dispose();
  }

  const lazyRegistry = await createRegistrySession({
    ...options,
    eagerness: 'lazy',
  });
  const lazySession = createTemplateAnalysisSession(lazyRegistry);
  try {
    const result = await lazySession.analyzeFile(fileName);
    assert.equal(result.diagnostics.length, 4);
    const view = lazyRegistry.current();
    assert.ok(view);
    assert.equal(
      capabilityStatus(
        view.byTagName('counter-element')!,
        AnalysisCapability.semantics
      ),
      'complete'
    );
    assert.equal(
      capabilityStatus(
        view.byTagName('other-element')!,
        AnalysisCapability.semantics
      ),
      'not-collected'
    );
  } finally {
    await lazyRegistry.dispose();
  }
});

test('local boolean and event checks report exact incompatible bindings', async () => {
  const fileName = '/virtual/index.ts';
  const componentFile = '/virtual/counter.ts';
  const source = `
import {html} from 'lit';
import './counter.js';
const listener = {handleEvent(event: Event) { void event; }};
html\`<input
  ?disabled=\${true}
  @good=\${() => {}}
  @object=\${listener}
  @nil=\${null}
>\`;
html\`<input ?disabled=\${'bad'}>\`;
html\`<input ?type=\${true} @bad=\${123}>\`;
`;
  const registry = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName, componentFile],
    files: [
      {fileName, text: source},
      {
        fileName: componentFile,
        text: `
export class CounterElement extends HTMLElement {
  active: boolean = false;
  count: number = 0;
}
customElements.define('counter-element', CounterElement);
`,
      },
      ...litPackageFiles(),
    ],
    compilerOptions,
  });
  const session = createTemplateAnalysisSession(registry);

  try {
    const result = await session.analyzeFile(fileName);
    assert.deepEqual(
      result.diagnostics.map((diagnostic) => ({
        source: diagnostic.source,
        name: source.slice(diagnostic.range.start, diagnostic.range.end),
      })),
      [
        {source: 'no-incompatible-type-binding', name: 'disabled'},
        {source: 'no-invalid-boolean-binding', name: 'type'},
        {source: 'no-noncallable-event-binding', name: 'bad'},
      ]
    );
    assert.deepEqual(result.issues, []);
  } finally {
    await registry.dispose();
  }
});

test('analysis reports explicit incompleteness without fabricated diagnostics', async () => {
  const fileName = '/virtual/index.ts';
  const componentFile = '/virtual/counter.ts';
  const source = `
import {html} from 'lit';
import {html as staticHtml, literal} from 'lit/static-html.js';
import './counter.js';
let tag = literal\`counter-element\`;
html\`<counter-element .count=\${missing}></counter-element>\`;
html\`<unknown-element .count=\${1}></unknown-element>\`;
html\`<counter-element .unknown=\${1}></counter-element>\`;
html\`<counter-element count=\${1}></counter-element>\`;
html\`<counter-element .count="before \${1}"></counter-element>\`;
staticHtml\`<\${tag}></\${tag}>\`;
`;
  const registry = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName, componentFile],
    files: [
      {fileName, text: source},
      {
        fileName: componentFile,
        text: `
export class CounterElement extends HTMLElement { count: number = 0; }
customElements.define('counter-element', CounterElement);
`,
      },
      ...litPackageFiles(),
    ],
    compilerOptions,
  });
  const session = createTemplateAnalysisSession(registry);

  try {
    const result = await session.analyzeFile(fileName);
    assert.deepEqual(result.diagnostics, []);
    const codes = result.issues.map((issue) => issue.code);
    for (const code of [
      'binding-type-unavailable',
      'unknown-template-component',
      'unknown-template-member',
      'unsupported-mixed-binding',
      'static-value-uncertainty',
    ]) {
      assert.ok(codes.includes(code), `Missing issue ${code}`);
    }
    for (const issue of result.issues) {
      assert.equal(issue.fileName, fileName);
      assert.ok(issue.range);
    }
  } finally {
    await registry.dispose();
  }
});

test('host-neutral completion, hover, and definition use current member evidence', async () => {
  const fileName = '/virtual/index.ts';
  const componentFile = '/virtual/counter.ts';
  const baseFile = '/virtual/base.ts';
  const source = `
import {html} from 'lit';
import './counter.js';
html\`<counter-element .count=\${1} .label=\${'x'}></counter-element>\`;
`;
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: '/virtual',
    rootFiles: [fileName, componentFile, baseFile],
    files: [
      {fileName, text: source},
      {
        fileName: baseFile,
        text: `
export class BaseElement extends HTMLElement {
  /** Inherited label documentation. */
  label: string = '';
}
`,
      },
      {
        fileName: componentFile,
        text: `
import {BaseElement} from './base.js';
export class CounterElement extends BaseElement {
  /** Current count documentation. */
  count: number = 0;
  other: number = 1;
}
customElements.define('counter-element', CounterElement);
`,
      },
      ...litPackageFiles(),
    ],
    compilerOptions,
  });
  const session = createTemplateAnalysisSession(registry);

  try {
    const completionPosition = source.indexOf('.count') + 1;
    const completion = await session.completeProperties(
      fileName,
      completionPosition
    );
    assert.deepEqual(
      completion.map((item) => item.name),
      ['other']
    );
    assert.equal(completion[0]?.typeText, 'number');
    assert.equal(completion[0]?.documentation, undefined);

    const countPosition = source.indexOf('.count') + 2;
    const hover = await session.hoverProperty(fileName, countPosition);
    assert.deepEqual(hover, {
      name: 'count',
      range: hover!.range,
      typeText: 'number',
      documentation: 'Current count documentation.',
    });
    assert.equal(source.slice(hover!.range.start, hover!.range.end), 'count');

    const definition = await session.definitionProperty(
      fileName,
      countPosition
    );
    assert.equal(definition?.target.fileName, componentFile);
    assert.deepEqual(definition?.originRange, hover?.range);

    const labelPosition = source.indexOf('.label') + 2;
    const inheritedHover = await session.hoverProperty(fileName, labelPosition);
    assert.equal(inheritedHover?.typeText, 'string');
    assert.equal(
      inheritedHover?.documentation,
      'Inherited label documentation.'
    );
    const inheritedDefinition = await session.definitionProperty(
      fileName,
      labelPosition
    );
    assert.equal(inheritedDefinition?.target.fileName, baseFile);

    assert.equal(
      await session.hoverProperty(fileName, source.indexOf('counter-element')),
      undefined
    );
    assert.equal(
      await session.definitionProperty(fileName, labelPosition + 1000),
      undefined
    );
  } finally {
    await registry.dispose();
  }
});

test('template cache and publication preserve snapshot isolation', async () => {
  const fileName = '/virtual/index.ts';
  const componentFile = '/virtual/counter.ts';
  const source = `
import {html} from 'lit';
import './counter.js';
html\`<counter-element .count=\${'bad'}></counter-element>\`;
`;
  const componentSource = `
export class CounterElement extends HTMLElement { count: number = 0; }
customElements.define('counter-element', CounterElement);
`;
  const options: DiscoveryOptions = {
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName, componentFile],
    files: [
      {fileName, text: source},
      {fileName: componentFile, text: componentSource},
      ...litPackageFiles(),
    ],
    compilerOptions,
  };
  const registry = await createRegistrySession(options);
  const session = createTemplateAnalysisSession(registry);

  try {
    const first = await session.analyzeFile(fileName);
    assert.equal(first.diagnostics.length, 1);

    const updatedComponent = componentSource.replace(
      'count: number',
      'count: string'
    );
    await registry.update([{fileName: componentFile, text: updatedComponent}]);
    const second = await session.analyzeFile(fileName);
    assert.equal(second.diagnostics.length, 0);
    assert.notEqual(second.snapshotId, first.snapshotId);
    assert.equal(second.documents[0], first.documents[0]);
    assert.equal(first.diagnostics.length, 1);
    assert.equal(Object.isFrozen(first), true);

    const shiftedSource = `const shifted = 0;\n${source}`;
    await registry.update([{fileName, text: shiftedSource}]);
    const third = await session.analyzeFile(fileName);
    assert.notEqual(third.documents[0], first.documents[0]);
    assert.equal(third.diagnostics.length, 0);

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      session.analyzeFile(fileName, {signal: controller.signal}),
      /abort/i
    );
    assert.equal(session.current(), third);
  } finally {
    await registry.dispose();
  }
});

test('superseded checker work rejects without publishing a current result', async () => {
  const fileName = '/virtual/index.ts';
  const componentFile = '/virtual/counter.ts';
  const source = `
import {html} from 'lit';
import './counter.js';
html\`<counter-element .count=\${'bad'}></counter-element>\`;
`;
  const componentSource = `
export class CounterElement extends HTMLElement { count: number = 0; }
customElements.define('counter-element', CounterElement);
`;
  const registry = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName, componentFile],
    files: [
      {fileName, text: source},
      {fileName: componentFile, text: componentSource},
      ...litPackageFiles(),
    ],
    compilerOptions,
  });
  const initialSession = createTemplateAnalysisSession(registry);

  try {
    const initial = await initialSession.analyzeFile(fileName);
    const describe = BindingContext.prototype.describe;
    vi.spyOn(BindingContext.prototype, 'describe').mockImplementation(
      async function (
        this: BindingContext,
        ...args: Parameters<typeof describe>
      ) {
        const text = await describe.apply(this, args);
        await registry.update([
          {
            fileName: componentFile,
            text: componentSource.replace('count: number', 'count: string'),
          },
        ]);
        return text;
      }
    );
    const session = createTemplateAnalysisSession(registry);

    await assert.rejects(session.analyzeFile(fileName), /superseded/i);
    assert.equal(session.current(), undefined);
    assert.equal(initialSession.current(), initial);
  } finally {
    await registry.dispose();
  }
});

test('eager and lazy analysis follow referenced output imports and overlays', async () => {
  const appConfig = '/virtual/app/tsconfig.json';
  const libConfig = '/virtual/lib/tsconfig.json';
  const appFile = '/virtual/app/index.ts';
  const counterFile = '/virtual/lib/src/counter.ts';
  const appSource = `
import {html} from 'lit';
export {CounterElement} from '../lib/dist/counter.js';
html\`<counter-element .count=\${'bad'}></counter-element>\`;
`;
  const counterSource = `
import {html} from 'lit';
export class CounterElement extends HTMLElement {
  count: number = 0;
  render() {
    return html\`<counter-element .count=\${'bad'}></counter-element>\`;
  }
}
customElements.define('counter-element', CounterElement);
`;
  const projectFiles = [
    {
      fileName: appConfig,
      text: JSON.stringify({
        compilerOptions: {
          strict: true,
          target: 'esnext',
          module: 'nodenext',
          moduleResolution: 'nodenext',
        },
        files: ['./index.ts'],
        references: [{path: '../lib'}],
      }),
    },
    {
      fileName: libConfig,
      text: JSON.stringify({
        compilerOptions: {
          composite: true,
          declaration: true,
          rootDir: './src',
          outDir: './dist',
          strict: true,
          target: 'esnext',
          module: 'nodenext',
          moduleResolution: 'nodenext',
        },
        files: ['./src/counter.ts'],
      }),
    },
    {fileName: appFile, text: appSource},
    {fileName: counterFile, text: counterSource},
    ...litPackageFiles(),
  ];

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'consumer',
      currentDirectory: '/virtual/app',
      configFileName: appConfig,
      files: projectFiles,
      eagerness,
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      const first = await session.analyzeFile(appFile);
      assert.equal(first.diagnostics.length, 1, eagerness);
      assert.equal(first.diagnostics[0]?.fileName, appFile);
      assert.equal(
        first.documents.every((document) => document.fileName === appFile),
        true
      );

      await registry.update([
        {
          fileName: counterFile,
          text: counterSource.replace('count: number', 'count: string'),
        },
      ]);
      const second = await session.analyzeFile(appFile);
      assert.equal(second.diagnostics.length, 0, eagerness);
      assert.equal(first.diagnostics.length, 1);
      assert.equal(second.documents[0], first.documents[0]);
      assert.equal(
        second.documents.every((document) => document.fileName === appFile),
        true
      );
    } finally {
      await registry.dispose();
    }
  }
});

test('compound expression ranges use the root expression type', async () => {
  const fileName = '/virtual/index.ts';
  const componentFile = '/virtual/counter.ts';
  const source = `
import {html} from 'lit';
import {html as staticHtml, literal} from 'lit/static-html.js';
import './counter.js';
const wrapper = {value: 1};
function getCount() { return 7; }
function getHandler() { return 123; }
const tagWrapper = {tag: literal\`counter-element\`};
html\`<counter-element .count=\${wrapper.value}></counter-element>\`;
html\`<counter-element .count=\${getCount()}></counter-element>\`;
html\`<counter-element @bad=\${getHandler()}></counter-element>\`;
staticHtml\`<\${tagWrapper.tag}></\${tagWrapper.tag}>\`;
`;
  const registry = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName, componentFile],
    files: [
      {fileName, text: source},
      {
        fileName: componentFile,
        text: `
export class CounterElement extends HTMLElement { count: number = 0; }
customElements.define('counter-element', CounterElement);
`,
      },
      ...litPackageFiles(),
    ],
    compilerOptions,
  });
  const session = createTemplateAnalysisSession(registry);

  try {
    const result = await session.analyzeFile(fileName);
    assert.deepEqual(
      result.diagnostics.map((diagnostic) => diagnostic.source),
      ['no-noncallable-event-binding']
    );
    assert.equal(
      result.issues.some((issue) => issue.code === 'static-value-uncertainty'),
      true
    );
  } finally {
    await registry.dispose();
  }
});

test('supersession during extraction rejects instead of mixing snapshots', async () => {
  const fileName = '/virtual/index.ts';
  const componentFile = '/virtual/counter.ts';
  const source = `
import {html} from 'lit';
import './counter.js';
html\`<counter-element .count=\${'bad'}></counter-element>\`;
`;
  const componentSource = `
export class CounterElement extends HTMLElement { count: number = 0; }
customElements.define('counter-element', CounterElement);
`;
  const registry = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName, componentFile],
    files: [
      {fileName, text: source},
      {fileName: componentFile, text: componentSource},
      ...litPackageFiles(),
    ],
    compilerOptions,
  });

  try {
    const proxy = new Proxy(registry, {
      get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver);
        if (property === 'extractTaggedTemplates') {
          return async (...args: unknown[]) => {
            const records = await value.apply(target, args);
            await target.update([
              {fileName, text: `const shifted = 0;\n${source}`},
              {
                fileName: componentFile,
                text: componentSource.replace('count: number', 'count: string'),
              },
            ]);
            return records;
          };
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as RegistrySession;
    const session = createTemplateAnalysisSession(proxy);

    await assert.rejects(session.analyzeFile(fileName), /superseded/i);
    assert.equal(session.current(), undefined);
  } finally {
    await registry.dispose();
  }
});

test('position features reuse the current analysis instead of re-extracting', async () => {
  const fileName = '/virtual/index.ts';
  const componentFile = '/virtual/counter.ts';
  const source = `
import {html} from 'lit';
import './counter.js';
html\`<counter-element .count=\${1}></counter-element>\`;
`;
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: '/virtual',
    rootFiles: [fileName, componentFile],
    files: [
      {fileName, text: source},
      {
        fileName: componentFile,
        text: `
export class CounterElement extends HTMLElement {
  count: number = 0;
  other: number = 1;
}
customElements.define('counter-element', CounterElement);
`,
      },
      ...litPackageFiles(),
    ],
    compilerOptions,
  });

  try {
    const extract = vi.spyOn(registry, 'extractTaggedTemplates');
    const lookup = vi.spyOn(BindingContext.prototype, 'expression');
    const session = createTemplateAnalysisSession(registry);
    await session.analyzeFile(fileName);
    assert.equal(extract.mock.calls.length, 1);
    assert.equal(lookup.mock.calls.length, 1);

    const position = source.indexOf('.count') + 2;
    await session.hoverProperty(fileName, position);
    await session.definitionProperty(fileName, position);
    await session.completeProperties(fileName, position);
    assert.equal(extract.mock.calls.length, 1);
    assert.equal(lookup.mock.calls.length, 1);
  } finally {
    await registry.dispose();
  }
});

test('template history follows the configured retention bound', async () => {
  const fileName = '/virtual/index.ts';
  const componentFile = '/virtual/counter.ts';
  const source = `
import {html} from 'lit';
import './counter.js';
html\`<counter-element .count=\${'bad'}></counter-element>\`;
`;
  const componentSource = `
export class CounterElement extends HTMLElement { count: number = 0; }
customElements.define('counter-element', CounterElement);
`;
  const options: DiscoveryOptions = {
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName, componentFile],
    files: [
      {fileName, text: source},
      {fileName: componentFile, text: componentSource},
      ...litPackageFiles(),
    ],
    compilerOptions,
  };
  const registry = await createRegistrySession(options);

  try {
    assert.throws(
      () => createTemplateAnalysisSession(registry, {retentionBound: -1}),
      /non-negative integer/
    );
    const session = createTemplateAnalysisSession(registry, {
      retentionBound: 0,
    });
    const first = await session.analyzeFile(fileName);
    await registry.update([
      {
        fileName: componentFile,
        text: componentSource.replace('count: number', 'count: string'),
      },
    ]);
    const second = await session.analyzeFile(fileName);
    assert.equal(second.documents[0], first.documents[0]);

    await registry.removeOverlays([componentFile]);
    const third = await session.analyzeFile(fileName);
    assert.equal(third.documents[0], first.documents[0]);

    await registry.update([
      {
        fileName: componentFile,
        text: componentSource.replace('count: number', 'count: boolean'),
      },
    ]);
    const fourth = await session.analyzeFile(fileName);
    assert.equal(fourth.documents[0], first.documents[0]);
  } finally {
    await registry.dispose();
  }
});

test('facade rejects non-project paths before lazy scope collection', async () => {
  const fileName = '/virtual/index.ts';
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [{fileName, text: 'export {};\n'}],
  });
  const session = createTemplateAnalysisSession(registry);

  try {
    await assert.rejects(
      session.analyzeFile('/outside/secret.ts'),
      /project source/i
    );
    assert.equal(session.current(), undefined);
    assert.equal(registry.current(), undefined);
  } finally {
    await registry.dispose();
  }
});

test('property checks use setter types and reject unavailable member semantics', async () => {
  const fileName = join(fixtureDirectory, 'src/review-accessors.ts');
  const componentFile = join(
    fixtureDirectory,
    'src/review-accessor-element.ts'
  );
  const source = [
    "import {html} from 'lit';",
    "import './review-accessor-element.js';",
    'html`<accessor-element .count=${"7"} .size=${"7"} .broken=${"bad"} .explicit=${"bad"}></accessor-element>`;',
  ].join('\n');
  const componentSource = [
    'export class AccessorElement extends HTMLElement {',
    '  get count(): number { return 1; }',
    '  set count(value: number | string) { void value; }',
    '  get size(): string | number { return 1; }',
    '  set size(value: number) { void value; }',
    '  broken: MissingType;',
    '  explicit: any;',
    '}',
    "customElements.define('accessor-element', AccessorElement);",
  ].join('\n');

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: fixtureDirectory,
      rootFiles: [fileName, componentFile],
      files: [
        {fileName, text: source},
        {fileName: componentFile, text: componentSource},
      ],
      compilerOptions,
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      const result = await session.analyzeFile(fileName);
      assert.deepEqual(
        result.diagnostics.map((diagnostic) => ({
          name: source.slice(diagnostic.range.start, diagnostic.range.end),
          targetType: diagnostic.targetTypeText,
        })),
        [{name: 'size', targetType: 'number'}]
      );
      assert.deepEqual(
        result.issues.map((issue) => issue.code),
        ['binding-type-unavailable']
      );
      assert.equal(
        (await session.hoverProperty(fileName, source.indexOf('.count') + 2))
          ?.typeText,
        'number'
      );
      assert.equal(
        await session.hoverProperty(fileName, source.indexOf('.broken') + 2),
        undefined
      );

      const component = registry.current()?.byTagName('accessor-element');
      assert.ok(component);
      assert.equal(
        (await registry.memberType(component.declarationEvidence.id, 'count'))
          ?.text,
        'number'
      );
    } finally {
      await registry.dispose();
    }
  }
});

test('canonical live and removal work while opaque directive wrappers stay incomplete', async () => {
  const fileName = join(fixtureDirectory, 'src/review-lit-values.ts');
  const componentFile = join(fixtureDirectory, 'src/counter-element.ts');
  const source = [
    "import {html, noChange, nothing} from 'lit';",
    "import {live} from 'lit/directives/live.js';",
    "import {guard} from 'lit/directives/guard.js';",
    "import './counter-element.js';",
    'const maybeDirective = Math.random() > 0.5 ? live(1) : 1;',
    'html`<counter-element .count=${live(1)}></counter-element>`;',
    'html`<counter-element .count=${noChange}></counter-element>`;',
    'html`<counter-element .count=${maybeDirective}></counter-element>`;',
    'html`<button @click=${guard([], () => () => {})}></button>`;',
    'html`<button @click=${nothing}></button>`;',
  ].join('\n');

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: fixtureDirectory,
      rootFiles: [fileName, componentFile],
      files: [{fileName, text: source}],
      compilerOptions,
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      const result = await session.analyzeFile(fileName);
      assert.deepEqual(result.diagnostics, []);
      assert.deepEqual(
        result.issues.map((issue) => issue.code),
        Array(2).fill('unsupported-lit-binding-value')
      );
    } finally {
      await registry.dispose();
    }
  }
});

test('expression handles stay snapshot-bound when member types have successors', async () => {
  const fileName = join(fixtureDirectory, 'src/review-handle-boundary.ts');
  const componentFile = join(fixtureDirectory, 'src/counter-element.ts');
  const source = [
    "import {html} from 'lit';",
    "import './counter-element.js';",
    'let value = 1;',
    'html`<counter-element .count=${value}></counter-element>`;',
  ].join('\n');
  const position = source.lastIndexOf('value');
  const range = {start: position, end: position + 'value'.length};

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: fixtureDirectory,
      rootFiles: [fileName, componentFile],
      files: [{fileName, text: source}],
      retentionBound: 0,
      compilerOptions,
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      await session.analyzeFile(fileName);
      const expression = await registry.getTypeAtRange(fileName, range);
      const component = registry.current()?.byTagName('counter-element');
      assert.ok(expression);
      assert.ok(component);
      const member = await registry.memberType(
        component.declarationEvidence.id,
        'count'
      );
      assert.ok(member);
      assert.equal(await registry.getTypeText(expression), 'number');

      await registry.update([
        {fileName, text: source.replace('value = 1', "value = 'bad'")},
      ]);
      await session.analyzeFile(fileName);
      await assert.rejects(
        registry.getTypeText(expression),
        /project|snapshot/i
      );
      await assert.rejects(
        contextFor(registry).read(registry.current()!, (access) =>
          access.resolveType(expression)
        ),
        /project|snapshot/i
      );
      assert.equal(await registry.getTypeText(member.reference), 'number');
    } finally {
      await registry.dispose();
    }
  }
});

test('position features reject cancellation and snapshot changes during enrichment', async () => {
  const fileName = join(fixtureDirectory, 'src/review-feature-race.ts');
  const componentFile = join(fixtureDirectory, 'src/counter-element.ts');
  const source = [
    "import {html} from 'lit';",
    "import './counter-element.js';",
    'html`<counter-element . ></counter-element>`;',
  ].join('\n');
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: fixtureDirectory,
    rootFiles: [fileName, componentFile],
    files: [{fileName, text: source}],
    compilerOptions,
  });

  try {
    const session = createTemplateAnalysisSession(registry);
    await session.analyzeFile(fileName);
    const position = source.indexOf(' .') + 2;
    for (const operation of [
      'completeProperties',
      'hoverProperty',
      'definitionProperty',
    ] as const) {
      await assert.rejects(
        session[operation](fileName, position, {
          signal: AbortSignal.abort(),
        }),
        /aborted/i
      );
    }

    let interrupted = false;
    const proxy = new Proxy(registry, {
      get(target, property, receiver) {
        if (property === 'enrich') {
          return async (...args: Parameters<typeof target.enrich>) => {
            if (!interrupted) {
              interrupted = true;
              await target.update([
                {
                  fileName,
                  text: "import {html} from 'lit';\nhtml`<div></div>`;\n",
                },
              ]);
            }
            return target.enrich(...args);
          };
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as RegistrySession;
    const racedSession = createTemplateAnalysisSession(proxy);
    await racedSession.analyzeFile(fileName);
    await assert.rejects(
      racedSession.completeProperties(fileName, position),
      /superseded/i
    );
  } finally {
    await registry.dispose();
  }
});

test('consumer analysis accepts a local imported source outside root files', async () => {
  const fileName = join(fixtureDirectory, 'src/review-imported-source.ts');
  const entryFile = join(fixtureDirectory, 'src/review-import-entry.ts');
  const configFile = join(fixtureDirectory, 'tsconfig.review-import.json');
  const source = [
    "import {html} from 'lit';",
    "import './counter-element.js';",
    'html`<counter-element .count=${1}></counter-element>`;',
  ].join('\n');
  const registry = await createRegistrySession({
    mode: 'consumer',
    currentDirectory: fixtureDirectory,
    configFileName: configFile,
    files: [
      {
        fileName: configFile,
        text: JSON.stringify({
          compilerOptions: {module: 'nodenext', target: 'esnext', strict: true},
          files: ['./src/review-import-entry.ts'],
        }),
      },
      {fileName: entryFile, text: "import './review-imported-source.js';\n"},
      {fileName, text: source},
    ],
  });
  const session = createTemplateAnalysisSession(registry);

  try {
    assert.equal(registry.isProjectSourceFile(entryFile), true);
    assert.equal(registry.isProjectSourceFile(fileName), true);
    const result = await session.analyzeFile(fileName);
    assert.equal(result.documents.length, 1);
    assert.deepEqual(result.diagnostics, []);
  } finally {
    await registry.dispose();
  }
});

test('static markup uncertainty suppresses dependent semantic verdicts', async () => {
  const fileName = join(fixtureDirectory, 'src/review-static-markup.ts');
  const componentFile = join(fixtureDirectory, 'src/counter-element.ts');
  const source = [
    "import {html as staticHtml, unsafeStatic} from 'lit/static-html.js';",
    "import './counter-element.js';",
    'staticHtml`${unsafeStatic("<!--")}<counter-element .count=${"bad"}></counter-element>-->`;',
    'staticHtml`${unsafeStatic("<textarea>")}<counter-element .count=${"bad"}></counter-element></textarea>`;',
  ].join('\n');

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: fixtureDirectory,
      rootFiles: [fileName, componentFile],
      files: [{fileName, text: source}],
      compilerOptions,
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      const result = await session.analyzeFile(fileName);
      assert.deepEqual(
        await session.complete(
          fileName,
          source.indexOf('<counter-element') + 1
        ),
        []
      );
      assert.deepEqual(
        await session.complete(fileName, source.indexOf('staticHtml')),
        []
      );
      assert.deepEqual(result.diagnostics, []);
      assert.equal(
        result.issues.filter(
          (issue) => issue.code === 'static-value-uncertainty'
        ).length,
        2
      );
      assert.equal(
        result.documents.every((document) =>
          document.bindings.every(
            (binding) =>
              binding.expressionIndexes.length === 0 ||
              binding.shape === 'unknown'
          )
        ),
        true
      );
    } finally {
      await registry.dispose();
    }
  }
});

test('completion isolates elements and lazy features enrich mixed properties', async () => {
  const fileName = join(fixtureDirectory, 'src/review-completion-target.ts');
  const componentFile = join(fixtureDirectory, 'src/counter-element.ts');
  const header = "import {html} from 'lit';\nimport './counter-element.js';\n";
  const duplicate =
    header +
    'html`<counter-element .count=${1}></counter-element><counter-element . ></counter-element>`;';
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: fixtureDirectory,
    rootFiles: [fileName, componentFile],
    files: [{fileName, text: duplicate}],
    compilerOptions,
  });
  const session = createTemplateAnalysisSession(registry);

  try {
    for (const [label, source] of [
      ['duplicate', duplicate],
      [
        'separate',
        header +
          'html`<counter-element .count=${1}></counter-element>`;\nhtml`<counter-element . ></counter-element>`;',
      ],
      ['unfinished', header + 'html`<counter-element .`'],
      [
        'ordinary attribute',
        header + 'html`<counter-element title="hello"></counter-element>`;',
      ],
    ] as const) {
      await registry.update([{fileName, text: source}]);
      const position =
        label === 'ordinary attribute'
          ? source.indexOf('hello') + 1
          : source.lastIndexOf(' .') + 2;
      assert.deepEqual(
        (await session.completeProperties(fileName, position)).map(
          (item) => item.name
        ),
        label === 'ordinary attribute' ? [] : ['count'],
        label
      );
    }

    const mixed =
      header + 'html`<counter-element .count="text${1}"></counter-element>`;';
    await registry.update([{fileName, text: mixed}]);
    const position = mixed.indexOf('.count') + 2;
    const analysis = await session.analyzeFile(fileName);
    assert.deepEqual(
      analysis.issues.map((issue) => issue.code),
      ['unsupported-mixed-binding']
    );
    assert.equal(
      (await session.hoverProperty(fileName, position))?.typeText,
      'number'
    );
    assert.equal(
      await session.definitionProperty(fileName, position).then(Boolean),
      true
    );
  } finally {
    await registry.dispose();
  }
});

test('generic and readonly write targets are explicitly unavailable', async () => {
  const fileName = join(fixtureDirectory, 'src/review-generic-writes.ts');
  const componentFile = join(
    fixtureDirectory,
    'src/review-generic-elements.ts'
  );
  const componentSource = [
    'class Base<T> extends HTMLElement {',
    '  get item(): T { throw new Error(); }',
    '  set item(value: T | null) { void value; }',
    '  get prop(): T { throw new Error(); }',
    '  set prop(value: T) { void value; }',
    '}',
    'export class NumberElement extends Base<number> {',
    '  count = 0;',
    '  get only(): number { return 1; }',
    '  readonly key = 1;',
    '  get valid(): number { return 2; }',
    '  set valid(value: number | null) { void value; }',
    '}',
    'export class StringElement extends Base<string> {}',
    "customElements.define('number-element', NumberElement);",
    "customElements.define('string-element', StringElement);",
  ].join('\n');
  const source = [
    "import {html} from 'lit';",
    "import './review-generic-elements.js';",
    'html`<number-element .item=${42}></number-element>`;',
    'html`<number-element .item=${"no"}></number-element>`;',
    'html`<number-element .prop=${42}></number-element>`;',
    'html`<string-element .item=${42}></string-element>`;',
    'html`<string-element .item=${"ok"}></string-element>`;',
    'html`<number-element .only=${1} .key=${1}></number-element>`;',
    'html`<number-element .valid=${42} .count=${"bad"}></number-element>`;',
  ].join('\n');

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: fixtureDirectory,
      rootFiles: [fileName, componentFile],
      files: [
        {fileName, text: source},
        {fileName: componentFile, text: componentSource},
      ],
      compilerOptions,
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      const result = await session.analyzeFile(fileName);
      assert.deepEqual(
        result.diagnostics.map((diagnostic) =>
          source.slice(diagnostic.range.start, diagnostic.range.end)
        ),
        ['count']
      );
      assert.equal(
        result.issues.filter(
          (issue) => issue.code === 'binding-type-unavailable'
        ).length,
        7
      );

      const component = registry.current()?.byTagName('number-element');
      assert.ok(component);
      for (const name of ['item', 'prop', 'only', 'key']) {
        assert.equal(
          await registry.memberWriteType(
            component.declarationEvidence.id,
            name
          ),
          undefined
        );
      }
      assert.equal(
        (
          await registry.memberWriteType(
            component.declarationEvidence.id,
            'valid'
          )
        )?.text,
        'number | null'
      );
      assert.equal(
        (await session.hoverProperty(fileName, source.indexOf('.only') + 2))
          ?.typeText,
        'number'
      );
    } finally {
      await registry.dispose();
    }
  }
});

test('generic Lit values and erroneous event members are incomplete', async () => {
  const fileName = join(fixtureDirectory, 'src/review-generic-lit-values.ts');
  const componentFile = join(fixtureDirectory, 'src/counter-element.ts');
  const source = [
    "import {html, nothing} from 'lit';",
    "import {type DirectiveResult} from 'lit/directive.js';",
    "import {live} from 'lit/directives/live.js';",
    "import './counter-element.js';",
    'declare const bad: {handleEvent: DoesNotExist};',
    'declare const other: {handleEvent: unknown};',
    'declare const explicit: {handleEvent: any};',
    'function show<D extends DirectiveResult, N extends typeof nothing>(directive: D, sentinel: N) {',
    '  html`<counter-element .count=${directive}></counter-element>`;',
    '  html`<button @click=${sentinel}></button>`;',
    '}',
    'show(live(1), nothing);',
    'html`<button @click=${bad}></button>`;',
    'html`<button @click=${other}></button>`;',
    'html`<button @click=${explicit}></button>`;',
  ].join('\n');

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: fixtureDirectory,
      rootFiles: [fileName, componentFile],
      files: [{fileName, text: source}],
      compilerOptions,
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      const result = await session.analyzeFile(fileName);
      assert.deepEqual(result.diagnostics, []);
      assert.equal(
        result.issues.filter(
          (issue) => issue.code === 'unsupported-lit-binding-value'
        ).length,
        1
      );
      assert.equal(
        result.issues.filter(
          (issue) => issue.code === 'binding-type-unavailable'
        ).length,
        2
      );
    } finally {
      await registry.dispose();
    }
  }
});

test('project admission follows the TypeScript program before lazy scope expansion', async () => {
  const currentDirectory = join(fixtureDirectory, 'app');
  const configFile = join(currentDirectory, 'tsconfig.json');
  const entryFile = join(currentDirectory, 'entry.ts');
  const localFile = join(currentDirectory, 'import.ts');
  const siblingFile = join(fixtureDirectory, 'common/helper.ts');
  const excludedFile = join(currentDirectory, 'excluded.ts');
  const missingFile = join(currentDirectory, 'nonexistent.ts');
  const dependencyFile = join(
    currentDirectory,
    'node_modules/example/index.ts'
  );
  const source = [
    "import {html} from 'lit';",
    'let value = 1;',
    'html`<button @click=${value}></button>`;',
  ].join('\n');

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'consumer',
      eagerness,
      currentDirectory,
      configFileName: configFile,
      files: [
        {
          fileName: configFile,
          text: JSON.stringify({
            compilerOptions: {
              target: 'esnext',
              rootDir: '..',
              module: 'nodenext',
              strict: true,
            },
            files: ['entry.ts'],
          }),
        },
        {
          fileName: entryFile,
          text: "import './import.js'; import '../common/helper.js';",
        },
        {fileName: localFile, text: source},
        {fileName: siblingFile, text: source},
        {fileName: excludedFile, text: source},
      ],
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      if (eagerness === 'lazy') {
        await (registry as LazyRegistrySession).collectScope([entryFile]);
      }
      for (const fileName of [localFile, siblingFile]) {
        assert.equal(registry.isProjectSourceFile(fileName), true);
        assert.equal(await registry.validateProjectSourceFile(fileName), true);
        const result = await session.analyzeFile(fileName);
        assert.equal(result.documents.length, 1);
        assert.equal(result.diagnostics.length, 1);
      }
      for (const fileName of [excludedFile, missingFile, dependencyFile]) {
        assert.equal(registry.isProjectSourceFile(fileName), false);
        assert.equal(await registry.validateProjectSourceFile(fileName), false);
        await assert.rejects(
          session.analyzeFile(fileName),
          /project source|dependency/i
        );
      }
    } finally {
      await registry.dispose();
    }
  }
});

test('completion and static features respect HTML lexical context', async () => {
  const fileName = join(fixtureDirectory, 'src/review-lexical-features.ts');
  const componentFile = join(fixtureDirectory, 'src/counter-element.ts');
  const header = "import {html} from 'lit';\nimport './counter-element.js';\n";
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: fixtureDirectory,
    rootFiles: [fileName, componentFile],
    files: [{fileName, text: header}],
    compilerOptions,
  });
  const session = createTemplateAnalysisSession(registry);

  try {
    for (const [template, needle, expected] of [
      ['<counter-element title="v1.2"></counter-element>', '1.2', []],
      [
        '<counter-element title="a > b" . ></counter-element>',
        ' . ',
        ['count'],
      ],
      ['<!-- <counter-element . > -->', ' . ', []],
    ] as const) {
      const source = `html\`${template}\`;`;
      await registry.update([{fileName, text: header + source}]);
      const position =
        header.length + source.indexOf(needle) + (expected.length > 0 ? 2 : 1);
      assert.deepEqual(
        (await session.completeProperties(fileName, position)).map(
          (item) => item.name
        ),
        expected
      );
    }

    const staticSource = [
      "import {html as staticHtml, unsafeStatic} from 'lit/static-html.js';",
      'staticHtml`${unsafeStatic("<!--")}<counter-element .count=${"bad"}></counter-element>-->`;',
    ].join('\n');
    await registry.update([{fileName, text: header + staticSource}]);
    const position = header.length + staticSource.lastIndexOf('.count') + 2;
    assert.equal(await session.hoverProperty(fileName, position), undefined);
    assert.equal(
      await session.definitionProperty(fileName, position),
      undefined
    );
  } finally {
    await registry.dispose();
  }
});

test('shared constraints are classified independently per recursion path', async () => {
  const fileName = join(fixtureDirectory, 'src/review-shared-constraints.ts');
  const componentFile = join(fixtureDirectory, 'src/counter-element.ts');
  const source = [
    "import {html} from 'lit';",
    "import {type DirectiveResult} from 'lit/directive.js';",
    "import './counter-element.js';",
    'function shared<T extends string, U extends T, V extends T>(pair: U | V, single: U) {',
    '  html`<counter-element .count=${pair}></counter-element>`;',
    '  html`<counter-element .count=${single}></counter-element>`;',
    '}',
    'function intersections<T extends string>(value: (T & {a: 1}) | (T & {b: 2})) {',
    '  html`<counter-element .count=${value}></counter-element>`;',
    '}',
    'function uncertain<T, D extends DirectiveResult>(a: T | D, b: D | T) {',
    '  html`<counter-element .count=${a}></counter-element>`;',
    '  html`<counter-element .count=${b}></counter-element>`;',
    '}',
    'function cycles<T extends U, U extends T, D extends DirectiveResult, E extends D, F extends string>(loop: T, directive: E, ordinary: F) {',
    '  html`<counter-element .count=${loop}></counter-element>`;',
    '  html`<counter-element .count=${directive}></counter-element>`;',
    '  html`<counter-element .count=${ordinary}></counter-element>`;',
    '}',
  ].join('\n');

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: fixtureDirectory,
      rootFiles: [fileName, componentFile],
      files: [{fileName, text: source}],
      compilerOptions,
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      const result = await session.analyzeFile(fileName);
      assert.equal(result.diagnostics.length, 4);
      assert.equal(
        result.issues.filter(
          (issue) => issue.code === 'binding-type-unavailable'
        ).length,
        3
      );
      assert.equal(
        result.issues.filter(
          (issue) => issue.code === 'unsupported-lit-binding-value'
        ).length,
        3
      );
    } finally {
      await registry.dispose();
    }
  }
});

test('first lazy analysis validates and publishes one project snapshot', async () => {
  const configFile = join(fixtureDirectory, 'tsconfig.two-roots.json');
  const rootA = join(fixtureDirectory, 'src/root-a.ts');
  const rootB = join(fixtureDirectory, 'src/root-b.ts');
  const localFile = join(fixtureDirectory, 'src/local.ts');
  const missingFile = join(fixtureDirectory, 'src/missing.ts');
  const template =
    "import {html} from 'lit';\nhtml`<button @click=${42}></button>`;";
  const registry = await createRegistrySession({
    mode: 'consumer',
    eagerness: 'lazy',
    currentDirectory: fixtureDirectory,
    configFileName: configFile,
    files: [
      {
        fileName: configFile,
        text: JSON.stringify({
          compilerOptions: {
            target: 'esnext',
            module: 'nodenext',
            strict: true,
          },
          files: ['src/root-a.ts', 'src/root-b.ts'],
        }),
      },
      {fileName: rootA, text: 'export const a = 1;'},
      {fileName: rootB, text: "import './local.js';\n" + template},
      {fileName: localFile, text: template},
    ],
  });
  const session = createTemplateAnalysisSession(registry);

  try {
    const result = await session.analyzeFile(rootB);
    assert.equal(result.documents.length, 1);
    for (const fileName of [rootB, localFile]) {
      assert.equal(registry.isProjectSourceFile(fileName), true);
      assert.equal(await registry.validateProjectSourceFile(fileName), true);
      assert.equal((await registry.extractTaggedTemplates(fileName)).length, 1);
    }

    await registry.update([{fileName: rootB, text: template}]);
    assert.equal(registry.isProjectSourceFile(localFile), false);
    await assert.rejects(session.analyzeFile(localFile), /project source/i);

    const emptyRegistry = await createRegistrySession({
      mode: 'consumer',
      eagerness: 'lazy',
      currentDirectory: fixtureDirectory,
      configFileName: configFile,
      files: [
        {
          fileName: configFile,
          text: JSON.stringify({
            compilerOptions: {module: 'nodenext', strict: true},
            files: ['src/root-a.ts'],
          }),
        },
        {fileName: rootA, text: 'export const a = 1;'},
      ],
    });
    try {
      const emptySession = createTemplateAnalysisSession(emptyRegistry);
      await assert.rejects(
        emptySession.analyzeFile(missingFile),
        /project source/i
      );
      assert.equal(emptyRegistry.current(), undefined);
    } finally {
      await emptyRegistry.dispose();
    }
  } finally {
    await registry.dispose();
  }
});

test('completion handles comments, raw text, declarations, casing, and static uncertainty', async () => {
  const fileName = join(fixtureDirectory, 'src/review-html-contexts.ts');
  const componentFile = join(fixtureDirectory, 'src/counter-element.ts');
  const cases = [
    ['comment arrow', '<!-- a > b <counter-element .| > -->', false, []],
    [
      'textarea',
      '<textarea><counter-element .| ></counter-element></textarea>',
      false,
      [],
    ],
    ['style', '<style>/* <counter-element .| > */</style>', false, []],
    [
      'doctype',
      '<!doctype html><counter-element .| ></counter-element>',
      false,
      ['count'],
    ],
    ['uppercase', '<COUNTER-ELEMENT .| ></COUNTER-ELEMENT>', false, ['count']],
    ['incomplete static', '<counter-element .count="existing" .|', false, []],
    [
      'closed static',
      '<counter-element .count="existing" .| ></counter-element>',
      false,
      [],
    ],
    [
      'static uncertain',
      '${unsafeStatic("<!--")}<counter-element .| ></counter-element>-->',
      true,
      [],
    ],
    [
      'static ordinary',
      '<counter-element .| ></counter-element>',
      true,
      ['count'],
    ],
  ] as const;
  let source = [
    "import {html} from 'lit';",
    "import {html as staticHtml, unsafeStatic} from 'lit/static-html.js';",
    "import './counter-element.js';",
    '',
  ].join('\n');
  const positions = cases.map(([, template, isStatic]) => {
    source += isStatic ? 'staticHtml`' : 'html`';
    const position = source.length + template.indexOf('|');
    source += template.replace('|', '') + '`;\n';
    return position;
  });

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: fixtureDirectory,
      rootFiles: [fileName, componentFile],
      files: [{fileName, text: source}],
      compilerOptions,
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      await session.analyzeFile(fileName);
      for (const [index, [label, , , expected]] of cases.entries()) {
        assert.deepEqual(
          (await session.completeProperties(fileName, positions[index]!)).map(
            (item) => item.name
          ),
          expected,
          label
        );
      }
    } finally {
      await registry.dispose();
    }
  }
});

test('markup resumes after exact RCDATA and RAWTEXT closing tags', async () => {
  const fileName = join(fixtureDirectory, 'src/review-raw-end.ts');
  const componentFile = join(fixtureDirectory, 'src/counter-element.ts');
  const cases: [string, string, string[]][] = [
    ...['textarea', 'title', 'style', 'script'].flatMap(
      (tag): [string, string, string[]][] => [
        [
          `${tag} completion`,
          `<${tag}>text</${tag}><counter-element .| ></counter-element>`,
          ['count'],
        ],
        [
          `${tag} event`,
          `<${tag}>text</${tag}><input @input=\${42}/>`,
          [
            ...(tag === 'style' ? ['no-invalid-css'] : []),
            'no-noncallable-event-binding',
          ],
        ],
        [
          `${tag} empty closing prefix`,
          `<${tag}>text</</${tag}><counter-element .| ></counter-element>`,
          ['count'],
        ],
        [
          `${tag} interrupted closing prefix`,
          `<${tag}>text</${tag.slice(0, 2)}</${tag}><counter-element .| ></counter-element>`,
          ['count'],
        ],
        [
          `${tag} interrupted closing name`,
          `<${tag}>text</${tag}</${tag}><input @input=\${42}/>`,
          [
            ...(tag === 'style' ? ['no-invalid-css'] : []),
            'no-noncallable-event-binding',
          ],
        ],
      ]
    ),
    [
      'case and whitespace',
      '<textarea>text</TEXTAREA ><counter-element .| ></counter-element>',
      ['count'],
    ],
    [
      'false suffix',
      '<textarea>text</textareaX><counter-element .| ></counter-element>',
      [],
    ],
    [
      'inside raw text',
      '<textarea><counter-element .| ></counter-element></textarea>',
      [],
    ],
    [
      'after expression',
      '<textarea>${"hi"}</textarea><counter-element .| ></counter-element>',
      ['count'],
    ],
    [
      'slash closing delimiter',
      '<textarea>text</textarea/><counter-element .| ></counter-element>',
      ['count'],
    ],
    [
      'non-HTML closing whitespace',
      '<textarea>text</textarea\u00a0><counter-element .| ></counter-element>',
      [],
    ],
    [
      'slash starts an unquoted value inside raw text',
      '<textarea name=/foo><counter-element .| ></counter-element></textarea>',
      [],
    ],
    [
      'slash starts an unquoted value before raw text ends',
      '<textarea name=/foo>text</textarea><counter-element .| ></counter-element>',
      ['count'],
    ],
    [
      'slash starts an ordinary unquoted URL',
      '<a href=/page><counter-element .| ></counter-element></a>',
      ['count'],
    ],
  ];
  let source = "import {html} from 'lit';\nimport './counter-element.js';\n";
  const positions = cases.map(([, template]) => {
    source += 'html`';
    const position = source.length + template.indexOf('|');
    source += template.replace('|', '') + '`;\n';
    return position;
  });

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: fixtureDirectory,
      rootFiles: [fileName, componentFile],
      files: [{fileName, text: source}],
      compilerOptions,
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      const result = await session.analyzeFile(fileName);
      for (const [index, [label, template, expected]] of cases.entries()) {
        if (template.includes('|')) {
          assert.deepEqual(
            (await session.completeProperties(fileName, positions[index]!)).map(
              (item) => item.name
            ),
            expected,
            label
          );
        } else {
          assert.deepEqual(
            result.diagnostics
              .filter(
                (diagnostic) =>
                  diagnostic.range.start >=
                    result.documents[index]!.templateRange.start &&
                  diagnostic.range.end <=
                    result.documents[index]!.templateRange.end
              )
              .map((diagnostic) => diagnostic.source),
            expected,
            label
          );
        }
      }
    } finally {
      await registry.dispose();
    }
  }
});

test('cold membership uses the complete program and one initial snapshot', async () => {
  const configFile = join(fixtureDirectory, 'tsconfig.cold.json');
  const rootFile = join(fixtureDirectory, 'src/probe-root.ts');
  const localFile = join(fixtureDirectory, 'src/probe-local.ts');
  const template =
    "import {html} from 'lit';\nhtml`<button @click=${42}></button>`;";

  for (const rootSource of [
    "import './probe-local.js';",
    '/// <reference path="./probe-local.ts" />\nexport {};',
  ]) {
    const registry = await createRegistrySession({
      mode: 'consumer',
      eagerness: 'lazy',
      currentDirectory: fixtureDirectory,
      configFileName: configFile,
      files: [
        {
          fileName: configFile,
          text: JSON.stringify({
            compilerOptions: {
              target: 'esnext',
              module: 'nodenext',
              strict: true,
            },
            files: ['src/probe-root.ts'],
          }),
        },
        {fileName: rootFile, text: rootSource},
        {fileName: localFile, text: template},
      ],
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      assert.throws(
        () => registry.isProjectSourceFile(localFile),
        /not initialized/i
      );
      assert.equal(await registry.validateProjectSourceFile(localFile), true);
      assert.equal(registry.isProjectSourceFile(localFile), true);
      assert.equal(
        (await registry.extractTaggedTemplates(localFile)).length,
        1
      );

      await session.analyzeFile(rootFile);
      await session.analyzeFile(localFile);
      assert.equal(registry.isProjectSourceFile(localFile), true);

      await registry.update([{fileName: rootFile, text: 'export {}'}]);
      assert.equal(registry.isProjectSourceFile(localFile), false);
      assert.equal(await registry.validateProjectSourceFile(localFile), false);
      await assert.rejects(session.analyzeFile(localFile), /project source/i);
    } finally {
      await registry.dispose();
    }
  }
});

test('cold lazy extraction follows overlay updates and removal', async () => {
  const configFile = join(fixtureDirectory, 'tsconfig.cold.json');
  const rootFile = join(fixtureDirectory, 'src/probe-root.ts');
  const initial = [
    'declare const html: (strings: TemplateStringsArray) => unknown;',
    'html`<p>old</p>`;',
  ].join('\n');
  const edited = initial.replace('old', 'edited');

  for (const mode of ['standalone', 'consumer'] as const) {
    for (const action of ['update', 'remove'] as const) {
      const options: DiscoveryOptions & {eagerness: 'lazy'} = {
        eagerness: 'lazy',
        currentDirectory: fixtureDirectory,
        ...(mode === 'standalone'
          ? {mode: 'standalone' as const, rootFiles: [rootFile]}
          : {mode: 'consumer' as const, configFileName: configFile}),
        files: [
          {fileName: rootFile, text: initial},
          {
            fileName: configFile,
            text: JSON.stringify({files: ['src/probe-root.ts']}),
          },
        ],
        ...(action === 'remove'
          ? {overlays: [{fileName: rootFile, text: edited}]}
          : {}),
      };
      const registry = await createRegistrySession(options);

      try {
        assert.equal(await registry.validateProjectSourceFile(rootFile), true);
        if (action === 'update') {
          await registry.update([{fileName: rootFile, text: edited}]);
        } else {
          await registry.removeOverlays([rootFile]);
        }

        const [record] = await registry.extractTaggedTemplates(rootFile);
        assert.ok(record);
        assert.equal(
          record.staticSegments[0]?.cookedText,
          action === 'update' ? '<p>edited</p>' : '<p>old</p>'
        );
      } finally {
        await registry.dispose();
      }
    }
  }
});

test('cold lazy membership follows import edits', async () => {
  const rootFile = join(fixtureDirectory, 'src/probe-root.ts');
  const localFile = join(fixtureDirectory, 'src/probe-local.ts');
  const localSource = [
    "import {html} from 'lit';",
    'html`<button @click=${42}></button>`;',
  ].join('\n');
  const rootWithImport = "import './probe-local.js';\nexport {};";

  for (const action of ['add', 'drop'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness: 'lazy',
      currentDirectory: fixtureDirectory,
      rootFiles: [rootFile],
      files: [
        {
          fileName: rootFile,
          text: action === 'add' ? 'export {};' : rootWithImport,
        },
        {fileName: localFile, text: localSource},
      ],
    });
    const session = createTemplateAnalysisSession(registry);

    try {
      assert.equal(
        await registry.validateProjectSourceFile(localFile),
        action === 'drop'
      );
      await registry.update([
        {
          fileName: rootFile,
          text: action === 'add' ? rootWithImport : 'export {};',
        },
      ]);

      const included = action === 'add';
      assert.equal(
        await registry.validateProjectSourceFile(localFile),
        included
      );
      assert.equal(registry.isProjectSourceFile(localFile), included);
      if (included) {
        const result = await session.analyzeFile(localFile);
        assert.deepEqual(
          result.diagnostics.map((diagnostic) => diagnostic.source),
          ['no-noncallable-event-binding']
        );
      } else {
        await assert.rejects(session.analyzeFile(localFile), /project source/i);
      }
    } finally {
      await registry.dispose();
    }
  }
});

test('concurrent cold registry extraction remains usable', async () => {
  const rootFile = join(fixtureDirectory, 'src/probe-root.ts');
  const initial =
    'declare const html: (strings: TemplateStringsArray) => unknown;\n' +
    'html`<p>old</p>`;';
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: fixtureDirectory,
    rootFiles: [rootFile],
    files: [{fileName: rootFile, text: initial}],
  });

  try {
    const extract = async () => {
      const [record] = await registry.extractTaggedTemplates(rootFile);
      assert.ok(record);
      return record.staticSegments[0]?.cookedText;
    };
    assert.deepEqual(await Promise.all([extract(), extract()]), [
      '<p>old</p>',
      '<p>old</p>',
    ]);
    assert.equal(await extract(), '<p>old</p>');

    await registry.update([
      {fileName: rootFile, text: initial.replace('old', 'new')},
    ]);
    assert.equal(await extract(), '<p>new</p>');
  } finally {
    await registry.dispose();
  }
});

test('cold admission and template analysis see an import added by a pending edit', async () => {
  const rootFile = join(fixtureDirectory, 'src/probe-root.ts');
  const localFile = join(fixtureDirectory, 'src/probe-local.ts');
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: fixtureDirectory,
    rootFiles: [rootFile],
    files: [
      {fileName: rootFile, text: 'export {};'},
      {
        fileName: localFile,
        text: "import {html} from 'lit';\nhtml`<button @click=${42}></button>`;",
      },
    ],
  });
  const session = createTemplateAnalysisSession(registry);

  try {
    const pending = registry.update([
      {fileName: rootFile, text: "import './probe-local.js';"},
    ]);
    await Promise.resolve();
    const [, valid] = await Promise.all([
      pending,
      registry.validateProjectSourceFile(localFile),
    ]);

    assert.equal(valid, true);
    assert.equal(registry.isProjectSourceFile(localFile), true);
    assert.equal(await registry.validateProjectSourceFile(localFile), true);
    const result = await session.analyzeFile(localFile);
    assert.deepEqual(
      result.diagnostics.map((item) => item.source),
      ['no-noncallable-event-binding']
    );

    await registry.removeOverlays([rootFile]);
    assert.equal(await registry.validateProjectSourceFile(localFile), false);
    await assert.rejects(session.analyzeFile(localFile), /project source/i);

    await registry.update([
      {fileName: rootFile, text: "import './probe-local.js';"},
    ]);
    assert.equal((await session.analyzeFile(localFile)).diagnostics.length, 1);
    await registry.update([{fileName: rootFile, text: 'export {};'}]);
    assert.equal(registry.isProjectSourceFile(localFile), false);
    await assert.rejects(session.analyzeFile(localFile), /project source/i);
    assert.equal((await session.analyzeFile(rootFile)).diagnostics.length, 0);
  } finally {
    await registry.dispose();
  }
});

test('standalone discovery accepts explicit package roots without admitting their templates', async () => {
  const pkg = '/virtual/node_modules/explicit/index.ts';
  const unrelated = '/virtual/node_modules/unrelated/index.ts';
  const root = '/virtual/app.ts';
  const local = '/virtual/local.ts';
  const source = [
    "import {html} from 'lit';",
    'export class PackageCard extends HTMLElement {',
    '  count = 0;',
    '  render() { return html`<button @click=${42}></button>`; }',
    '}',
    "customElements.define('package-card', PackageCard);",
  ].join('\n');
  const options = {
    mode: 'standalone' as const,
    currentDirectory: '/virtual',
    rootFiles: [root, pkg],
    files: [
      ...litPackageFiles(),
      {fileName: pkg, text: source},
      {
        fileName: unrelated,
        text: source.replace('package-card', 'unused-card'),
      },
      {fileName: root, text: "import './local.js';"},
      {fileName: local, text: 'export {};'},
    ],
  };

  const eager = await createRegistrySession(options);
  const lazy = await createRegistrySession({...options, eagerness: 'lazy'});
  try {
    const expected = await eager.collect();
    const card = expected.byTagName('package-card');
    assert.ok(card);
    assert.equal(expected.byTagName('unused-card'), undefined);
    const analysis = createTemplateAnalysisSession(lazy);
    const rejectTemplates = async () => {
      const before = lazy.current();
      assert.equal(lazy.isProjectSourceFile(pkg), false);
      assert.equal(await lazy.validateProjectSourceFile(pkg), false);
      await assert.rejects(lazy.extractTaggedTemplates(pkg), /dependency/i);
      await assert.rejects(
        analysis.analyzeFile(pkg),
        /dependency|project source/i
      );
      assert.equal(lazy.current(), before);
    };

    await assert.rejects(eager.extractTaggedTemplates(pkg), /dependency/i);
    await assert.rejects(
      createTemplateAnalysisSession(eager).analyzeFile(pkg),
      /project source/i
    );
    assert.equal(eager.current(), expected);
    await rejectTemplates();
    await assert.rejects(lazy.collectScope([unrelated]), /dependency/i);
    assert.equal((await lazy.collect()).snapshotId, '');
    const first = await lazy.collectScope([pkg]);
    assert.equal(
      first.byTagName('package-card')?.declaration.name,
      card.declaration.name
    );
    assert.equal(first.byTagName('unused-card'), undefined);
    const id = first.byTagName('package-card')!.declarationEvidence.id;
    await lazy.enrich([id]);
    await rejectTemplates();
    assert.equal((await lazy.memberType(id, 'count'))?.text, 'number');

    const extension = await createRegistrySession({
      ...options,
      eagerness: 'lazy',
    });
    try {
      await extension.collectScope([root]);
      const expanded = await extension.collectScope([pkg]);
      assert.ok(expanded.byTagName('package-card'));
      assert.equal(expanded.byTagName('unused-card'), undefined);
    } finally {
      await extension.dispose();
    }

    await lazy.collectScope([root, local]);
    const changed = await lazy.update([{fileName: root, text: 'export {};'}]);
    assert.equal(lazy.isProjectSourceFile(local), false);
    assert.equal(
      (await lazy.collectScope([pkg, root])).snapshotId,
      changed.snapshotId
    );
    assert.ok(changed.byTagName('package-card'));
    await assert.rejects(lazy.collectScope([unrelated]), /dependency/i);
    await rejectTemplates();

    const restored = await lazy.removeOverlays([root]);
    assert.equal(lazy.isProjectSourceFile(local), true);
    assert.equal(
      (await lazy.collectScope([pkg, root])).snapshotId,
      restored.snapshotId
    );
    assert.equal(restored.containsOverlays, false);
    assert.ok(restored.byTagName('package-card'));
    assert.equal(restored.byTagName('unused-card'), undefined);
    await rejectTemplates();
  } finally {
    await lazy.dispose();
    await eager.dispose();
  }
});

function bindingFixture(markup: string, member = 'active = false;') {
  const fileName = '/virtual/main.ts';
  const text = [
    "import {html} from 'lit';",
    'export class Example extends HTMLElement { ' + member + ' }',
    "customElements.define('x-example', Example);",
    'html`' + markup + '`;',
  ].join('\n');

  return {
    fileName,
    text,
    options: {
      mode: 'standalone' as const,
      currentDirectory: '/virtual',
      rootFiles: [fileName],
      files: [{fileName, text}, ...litPackageFiles()],
      compilerOptions,
    },
  };
}

function activeSnapshot(registry: RegistrySession) {
  return (
    registry as unknown as {
      engine: {state: {snapshot: {dispose(): Promise<void>}}};
    }
  ).engine.state.snapshot;
}

test('a failed boolean operand waits for the pending checker request during shutdown', async () => {
  const {fileName, options} = bindingFixture('<input ?disabled=${1}>');
  const registry = await createRegistrySession(options);
  const session = createTemplateAnalysisSession(registry);
  const release = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  let finished = false;
  try {
    const view = await registry.collect();
    const dispose = vi.spyOn(activeSnapshot(registry), 'dispose');
    await contextFor(registry).read(view, async ({checker}) => {
      const display = checker.typeToString.bind(checker);
      let first = true;
      checker.typeToString = async (...args) => {
        if (first) {
          first = false;
          throw new Error('failed operand');
        }
        entered.resolve();
        await release.promise;
        const text = await display(...args);
        finished = true;
        return text;
      };
    });
    const pending = session.analyzeFile(fileName);
    await Promise.race([
      entered.promise,
      pending.then(() => assert.fail('expected a boolean diagnostic')),
    ]);
    const failed = assert.rejects(pending, /failed operand/);
    const closing = registry.dispose();
    await assert.rejects(registry.collect(), /disposed/);
    await setImmediate();
    assert.equal(dispose.mock.calls.length, 0);
    release.resolve();
    await failed;
    assert.ok(finished);
    await closing;
    assert.equal(dispose.mock.calls.length, 1);
    assert.equal(session.current(), undefined);
  } finally {
    release.resolve();
    await registry.dispose();
  }
});

for (const retentionBound of [0, 1]) {
  test(`template check holds the evicted snapshot at bound ${retentionBound}`, async () => {
    const {fileName, text, options} = bindingFixture(
      '<x-example .active=${1}></x-example>'
    );
    const registry = await createRegistrySession({...options, retentionBound});
    const session = createTemplateAnalysisSession(registry);
    const release = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    try {
      const initial = await session.analyzeFile(fileName);
      assert.equal(initial.diagnostics.length, 1);
      const dispose = vi.spyOn(activeSnapshot(registry), 'dispose');
      await contextFor(registry).read(
        registry.current()!,
        async ({checker}) => {
          const compare = checker.isTypeAssignableTo.bind(checker);
          checker.isTypeAssignableTo = async (...args) => {
            entered.resolve();
            await release.promise;
            return compare(...args);
          };
        }
      );
      const pending = session.analyzeFile(fileName);
      await Promise.race([
        entered.promise,
        pending.then(() => assert.fail('expected a comparison')),
      ]);
      for (let index = 0; index <= retentionBound; index++) {
        await registry.update([
          {fileName, text: text.replace('false', String(index))},
        ]);
      }
      assert.equal(dispose.mock.calls.length, 0);
      release.resolve();
      await assert.rejects(pending, /superseded/);
      assert.equal(dispose.mock.calls.length, 1);
      assert.equal(session.current(), initial);
      const corrected = await session.analyzeFile(fileName);
      assert.deepEqual(corrected.diagnostics, []);
      await registry.removeOverlays([fileName]);
      const restored = await session.analyzeFile(fileName);
      assert.notEqual(restored.snapshotId, initial.snapshotId);
      assert.deepEqual(restored.diagnostics, initial.diagnostics);
    } finally {
      release.resolve();
      await registry.dispose();
    }
  });
}

test('template cancellation skips dispatch or discards late answers and allows retry', async () => {
  const {fileName, options} = bindingFixture(
    '<x-example .active=${1}></x-example>'
  );
  const registry = await createRegistrySession(options);
  const session = createTemplateAnalysisSession(registry);
  try {
    const previous = await session.analyzeFile(fileName);
    const controller = new AbortController();
    let calls = 0;
    await contextFor(registry).read(registry.current()!, async ({checker}) => {
      const compare = checker.isTypeAssignableTo.bind(checker);
      checker.isTypeAssignableTo = async (...args) => {
        calls++;
        const pending = compare(...args);
        controller.abort();
        return pending;
      };
    });
    await assert.rejects(
      session.analyzeFile(fileName, {signal: AbortSignal.abort()}),
      /abort/i
    );
    assert.equal(calls, 0);
    await assert.rejects(
      session.analyzeFile(fileName, {signal: controller.signal}),
      /abort/i
    );
    assert.equal(calls, 1);
    assert.equal(session.current(), previous);
    assert.deepEqual(
      (await session.analyzeFile(fileName)).diagnostics,
      previous.diagnostics
    );
    assert.equal(calls, 2);
  } finally {
    await registry.dispose();
  }
});

for (const race of ['none', 'before adoption', 'before publication'] as const) {
  test(`lazy analysis adopts only its own current generation, refresh ${race}`, async () => {
    const {fileName, options} = bindingFixture(
      '<x-example .active=${1}></x-example>'
    );
    const registry = await createRegistrySession({
      ...options,
      eagerness: 'lazy',
    });
    const session = createTemplateAnalysisSession(registry);
    try {
      const enrich = registry.enrich.bind(registry);
      let adopted = 0;
      registry.enrich = async (...args) => {
        const before = registry.current()!;
        const refreshed = await enrich(...args);
        assert.equal(refreshed.snapshotId, before.snapshotId);
        assert.ok(refreshed.generation > before.generation);
        adopted = refreshed.generation;
        if (race === 'before adoption') await enrich([]);
        return refreshed;
      };
      if (race === 'before publication') {
        const member = registry.memberWriteType.bind(registry);
        registry.memberWriteType = async (...args) => {
          const target = await member(...args);
          await enrich([]);
          return target;
        };
      }
      const pending = session.analyzeFile(fileName);
      if (race === 'none') {
        const result = await pending;
        assert.equal(result.generation, adopted);
        assert.equal(result.generation, registry.current()!.generation);
        assert.equal(result.diagnostics.length, 1);
      } else {
        await assert.rejects(pending, /superseded/);
        assert.equal(session.current(), undefined);
        assert.ok(registry.current()!.generation > adopted);
      }
      assert.ok(adopted > 0);
    } finally {
      await registry.dispose();
    }
  });
}

for (const empty of [false, true]) {
  test(`completion checks the enriched generation for ${empty ? 'empty' : 'nonempty'} results`, async () => {
    const {fileName, text, options} = bindingFixture(
      '<x-example . ></x-example>',
      empty ? 'readonly active=false;' : 'active=false;'
    );
    const registry = await createRegistrySession({
      ...options,
      eagerness: 'lazy',
    });
    const session = createTemplateAnalysisSession(registry);
    try {
      const extract = vi.spyOn(registry, 'extractTaggedTemplates');
      const original = await session.analyzeFile(fileName);
      const generation = original.generation;
      const position = text.indexOf(' .') + 2;
      if (empty) {
        const enrich = registry.enrich.bind(registry);
        registry.enrich = async (...args) => {
          const result = await enrich(...args);
          await enrich([]);
          return result;
        };
        await assert.rejects(
          session.completeProperties(fileName, position),
          /superseded/
        );
      } else {
        const items = await session.completeProperties(fileName, position);
        assert.deepEqual(
          items.map((item) => item.name),
          ['active']
        );
      }
      assert.equal(registry.current()!.snapshotId, original.snapshotId);
      assert.ok(registry.current()!.generation > generation);
      assert.equal(session.current(), original);
      assert.equal(original.generation, generation);
      assert.equal(extract.mock.calls.length, 1);
      await session.hoverProperty(fileName, position);
      assert.equal(extract.mock.calls.length, 2);
    } finally {
      await registry.dispose();
    }
  });
}

test('static HTML shares one full expression lookup across lazy enrichment', async () => {
  const {fileName, text, options} = bindingFixture(
    '<x-example .active=${getNumber()}></x-example>'
  );
  const source = text.replace(
    "from 'lit';",
    "from 'lit/static-html.js';\ndeclare function getNumber(): number;"
  );
  const registry = await createRegistrySession({
    ...options,
    eagerness: 'lazy',
    files: [{fileName, text: source}, ...litPackageFiles()],
  });
  try {
    const lookup = vi.spyOn(BindingContext.prototype, 'expression');
    const enrich = registry.enrich.bind(registry);
    registry.enrich = async (...args) => {
      assert.equal(lookup.mock.calls.length, 1);
      const before = activeSnapshot(registry);
      const refreshed = await enrich(...args);
      assert.equal(activeSnapshot(registry), before);
      return refreshed;
    };
    const result =
      await createTemplateAnalysisSession(registry).analyzeFile(fileName);
    assert.equal(result.diagnostics[0]?.sourceTypeText, 'number');
    assert.equal(lookup.mock.calls.length, 2);
    assert.equal(lookup.mock.results[0].value, lookup.mock.results[1].value);
  } finally {
    await registry.dispose();
  }
});

test('static HTML shares lookups within a batch file and isolates equal source offsets', async (t) => {
  const {options} = bindingFixture('');
  const files = ['/virtual/first.ts', '/virtual/second.ts'].map(
    (fileName, i) => ({
      fileName,
      text: [
        "import {html} from 'lit/static-html.js';",
        "import './main.js';",
        'const value = ' + (i ? 'true' : '1234') + ';',
        'html`<x-example .active=${value}></x-example>`;',
      ].join('\n'),
    })
  );

  const registry = await createRegistrySession({
    ...options,
    eagerness: 'lazy',
    rootFiles: [...options.rootFiles, ...files.map(({fileName}) => fileName)],
    files: [...options.files, ...files],
  });

  t.onTestFinished(() => registry.dispose());
  const lookup = vi.spyOn(BindingContext.prototype, 'expression');
  const session = createTemplateAnalysisSession(registry);
  const [first, second] = await session.analyzeFiles(
    files.map(({fileName}) => fileName)
  );
  assert.equal(first.diagnostics[0].source, 'no-incompatible-type-binding');
  assert.equal(second.diagnostics.length, 0);
  const promises = lookup.mock.results.map(({value}) => value);
  assert.equal(promises.length, 4);
  assert.equal(new Set(promises).size, 2);
  for (const promise of new Set(promises)) {
    assert.equal(promises.filter((other) => promise === other).length, 2);
  }
});

test('local Lit names, listener unions and incomplete values use declaration and checker evidence', async () => {
  const {fileName, text, options} = bindingFixture(
    [
      '<x-example .active=${nothing}></x-example><input ?disabled=${noChange} @good=${listener} @bad=${mixed}>',
      '<input ?disabled=${unknownValue} @missing=${missing}>',
      '<input ?disabled=${broad} @nil=${undefined} @never=${bottom}>',
      '<x-example .active=${local}></x-example>',
    ].join('')
  );
  const source = text.replace(
    'html`',
    [
      'type DirectiveResult = boolean;',
      'type StaticValue = boolean;',
      'declare const nothing: DirectiveResult;',
      'declare const noChange: StaticValue;',
      'declare const local: DirectiveResult;',
      'declare const listener: (()=>void) | {handleEvent():void} | null;',
      'declare const mixed: typeof listener | number;',
      'declare const unknownValue: unknown, broad:any, bottom:never;',
      'html`',
    ].join('\n')
  );
  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      ...options,
      eagerness,
      files: [{fileName, text: source}, ...litPackageFiles()],
    });
    try {
      const result =
        await createTemplateAnalysisSession(registry).analyzeFile(fileName);
      assert.deepEqual(
        result.diagnostics.map(({source: code, range}) => [
          code,
          source.slice(range.start, range.end),
        ]),
        [['no-noncallable-event-binding', 'bad']]
      );
      assert.deepEqual(
        result.issues.map((issue) => issue.code),
        ['binding-type-unavailable', 'binding-type-unavailable']
      );
    } finally {
      await registry.dispose();
    }
  }
});

test('a JS dependency added during expansion provides the final checker setter', async () => {
  const fileName = '/virtual/main.ts';
  const text = [
    "import {html} from 'lit';",
    "import 'example-widget';",
    'html`<x-example .count=${"ok"}></x-example>`;',
    'html`<x-example .count=${42}></x-example>`;',
  ].join('\n');

  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: '/virtual',
      rootFiles: [fileName],
      compilerOptions: {
        ...compilerOptions,
        allowJs: true,
        maxNodeModuleJsDepth: 0,
      },
      files: [
        {fileName, text},
        ...litPackageFiles(),
        {
          fileName: '/virtual/node_modules/example-widget/package.json',
          text: JSON.stringify({
            name: 'example-widget',
            type: 'module',
            exports: './index.js',
          }),
        },
        {
          fileName: '/virtual/node_modules/example-widget/index.js',
          text: `
          export class Example extends HTMLElement {
            /** @returns {number} */
            get count() { return 1; }
            /** @param {string} value */
            set count(value) {}
          }
          customElements.define('x-example',Example);
        `,
        },
      ],
    });
    try {
      const session = createTemplateAnalysisSession(registry);
      const result = await session.analyzeFile(fileName);
      assert.deepEqual(result.issues, []);
      assert.deepEqual(
        result.diagnostics.map((d) => [d.range.start, d.targetTypeText]),
        [[text.lastIndexOf('.count') + 1, 'string']]
      );
      assert.equal(
        (await session.hoverProperty(fileName, text.indexOf('.count') + 2))
          ?.typeText,
        'number'
      );
    } finally {
      await registry.dispose();
    }
  }
});

test('boolean bindings resolve Lit aliases before checking sources and targets', async () => {
  const fileName = join(fixtureDirectory, 'src/boolean-alias.ts');
  const text = [
    "import {html,LitElement} from 'lit';",
    'export class Toggle extends LitElement {',
    '  static properties = { active: {attribute:"is-active",type:Boolean}, label:{attribute:"aria-label"} };',
    '  active=false;',
    '  label="";',
    '}',
    'customElements.define("x-toggle",Toggle);',
    'declare const flag: boolean|null;',
    'html`<x-toggle ?is-active=${flag}></x-toggle>`;',
    'html`<x-toggle ?is-active=${"bad"} ?aria-label=${true}></x-toggle>`;',
  ].join('\n');
  for (const eagerness of ['eager', 'lazy'] as const) {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: fixtureDirectory,
      rootFiles: [fileName],
      files: [{fileName, text}],
      compilerOptions,
    });
    try {
      const result =
        await createTemplateAnalysisSession(registry).analyzeFile(fileName);
      assert.deepEqual(result.issues, []);
      assert.deepEqual(
        result.diagnostics.map((d) => [d.range.start, d.targetTypeText]),
        [
          [text.lastIndexOf('?is-active') + 1, 'boolean'],
          [text.lastIndexOf('?aria-label') + 1, 'string'],
        ]
      );
    } finally {
      await registry.dispose();
    }
  }
});

for (const eagerness of ['eager', 'lazy'] as const) {
  test(`${eagerness} checks Lit and JS-only literal unions independently of conversion options`, async (t) => {
    const fileName = join(fixtureDirectory, 'src/union-consumer.ts');
    const jsPackage = join(fixtureDirectory, 'node_modules/js-only');
    const source = [
      "import {html} from 'lit';",
      "import './union-component.js';",
      "import 'js-only';",
      "html`<x-config .mode=${'compact'}></x-config><x-config .mode=${'other'}></x-config>`;",
      "html`<x-js .mode=${'full'}></x-js><x-js .mode=${'other'}></x-js>`;",
    ].join('\n');
    const registry = await createRegistrySession({
      mode: 'standalone',
      currentDirectory: fixtureDirectory,
      eagerness,
      rootFiles: [fileName],
      compilerOptions,
      files: [
        {fileName, text: source},
        {
          fileName: join(fixtureDirectory, 'src/union-component.ts'),
          text: `
          import {LitElement} from 'lit';
          export class Config extends LitElement {
            static properties = {mode: {type: String, converter: {fromAttribute() { throw Error('never'); }}}};
            mode: 'compact' | 'full' = 'compact';
          }
          customElements.define('x-config',Config);
        `,
        },
        {
          fileName: join(jsPackage, 'package.json'),
          text: JSON.stringify({name: 'js-only', exports: './index.js'}),
        },
        {
          fileName: join(jsPackage, 'index.js'),
          text: `
          export class JsOnly extends HTMLElement {
            /** @type {'compact' | 'full'} */
            mode = 'full';
          }
          customElements.define('x-js',JsOnly);
        `,
        },
      ],
    });
    t.onTestFinished(() => registry.dispose());
    const session = createTemplateAnalysisSession(registry);
    const result = await session.analyzeFile(fileName);
    assert.deepEqual(result.issues, []);
    assert.deepEqual(
      result.diagnostics.map((item) => [
        item.source,
        item.sourceTypeText,
        item.range.start,
      ]),
      [
        [
          'no-incompatible-type-binding',
          '"other"',
          source.indexOf(".mode=${'other'}") + 1,
        ],
        [
          'no-incompatible-type-binding',
          '"other"',
          source.lastIndexOf(".mode=${'other'}") + 1,
        ],
      ]
    );
    const view = registry.current()!;
    const options = view
      .byTagName('x-config')
      ?.memberConfigurations?.find(
        (config) => config.memberName === 'mode'
      )?.options;
    assert.deepEqual(
      options?.map((option) => option.name),
      ['type', 'converter']
    );
    for (const tag of ['x-config', 'x-js']) {
      const componentId = view.byTagName(tag)!.declarationEvidence.id;
      const read = await registry.memberType(componentId, 'mode');
      const write = await registry.memberWriteType(componentId, 'mode');
      assert.ok(read && write);
      for (const query of [read, write]) {
        assert.equal(query.reference.snapshotId, result.snapshotId);
        assert.match(query.text, /compact/);
        assert.match(query.text, /full/);
      }

      for (const value of ["'compact'", "'full'", "'other'"]) {
        const start = source.indexOf(value);
        const expression = await registry.getTypeAtRange(fileName, {
          start,
          end: start + value.length,
        });
        assert.ok(expression);
        assert.equal(
          await registry.isAssignable(expression, write.reference),
          value !== "'other'"
        );
      }
    }
  });
}

test('cold batch enrichment fetches a shared declaration source only once', async (t) => {
  const files = Array.from({length: 5}, (_, i) => ({
    fileName: join(fixtureDirectory, 'src/batch-' + i + '.ts'),
    text: [
      "import {html, LitElement} from 'lit';",
      `export class Card${i} extends LitElement { count = 0; }`,
      `customElements.define("x-card-${i}", Card${i});`,
      'html`<x-card-' + i + " .count=${'bad'}></x-card-" + i + '>`;',
    ].join('\n'),
  }));
  const rootFiles = files.map(({fileName}) => fileName);
  // A merged member must be resolved to decide which declaration wins.
  const augmentation = {
    fileName: join(fixtureDirectory, 'src/batch-augmentation.ts'),
    text: 'export {}; declare global {interface HTMLElement { click(): void; focus(options?: FocusOptions): void; }}',
  };
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: fixtureDirectory,
    rootFiles: [...rootFiles, augmentation.fileName],
    files: [...files, augmentation],
    compilerOptions,
  });
  t.onTestFinished(() => registry.dispose());
  const api = Reflect.get(contextFor(registry), 'client');
  const wire = Reflect.get(api, 'client') as {
    apiRequestBinary(method: string, params: {file: string}): Promise<unknown>;
  };
  // Count actual TS7 source requests, not calls satisfied from its local cache.
  const requests = vi.spyOn(wire, 'apiRequestBinary');
  const enrich = vi.spyOn(registry, 'enrich');
  const results =
    await createTemplateAnalysisSession(registry).analyzeFiles(rootFiles);
  assert.equal(enrich.mock.calls.length, 1);
  assert.equal(enrich.mock.calls[0][0].length, files.length);
  for (const result of results) {
    assert.equal(result.generation, registry.current()!.generation);
    assert.equal(result.diagnostics[0].source, 'no-incompatible-type-binding');
  }
  const transfers = requests.mock.calls.filter(
    ([method, params]) =>
      method === 'getSourceFile' && /lib\.dom\.d\.ts$/i.test(params.file)
  );
  assert.equal(transfers.length, 1);
});
