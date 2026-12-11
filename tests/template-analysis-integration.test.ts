import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';

import {
  AnalysisCapability,
  capabilityStatus,
  createRegistrySession,
  createTemplateAnalysisSession,
  type DiscoveryOptions,
  type RegistrySession,
} from '../packages/analyzer-core/dist/index.js';

const legacyDirectory = fileURLToPath(
  new URL('fixtures/legacy/', import.meta.url)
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

test('legacy counter fixture produces an exact property diagnostic', async () => {
  const consumerFile = join(
    legacyDirectory,
    'src/incompatible-type-binding.ts'
  );
  const counterFile = join(legacyDirectory, 'src/counter-element.ts');
  const source = await readFile(consumerFile, 'utf8');
  const registry = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: legacyDirectory,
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
html\`<counter-element
  ?active=\${true}
  @good=\${() => {}}
  @object=\${listener}
  @nil=\${null}
></counter-element>\`;
html\`<counter-element ?active=\${'bad'}></counter-element>\`;
html\`<counter-element ?count=\${true} @bad=\${123}></counter-element>\`;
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
        {source: 'no-incompatible-type-binding', name: 'active'},
        {source: 'no-incompatible-type-binding', name: 'count'},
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
const tag = literal\`counter-element\`;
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
      'unsupported-attribute-binding',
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
    let supersede = false;
    const proxy = new Proxy(registry, {
      get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver);
        if (property === 'getTypeText') {
          return async (...args: unknown[]) => {
            const result = await value.apply(target, args);
            if (!supersede) {
              supersede = true;
              await target.update([
                {
                  fileName: componentFile,
                  text: componentSource.replace(
                    'count: number',
                    'count: string'
                  ),
                },
              ]);
            }
            return result;
          };
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as RegistrySession;
    const session = createTemplateAnalysisSession(proxy);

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
    let extractionCalls = 0;
    let expressionTypeCalls = 0;
    const proxy = new Proxy(registry, {
      get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver);
        if (property === 'extractTaggedTemplates') {
          extractionCalls++;
        }
        if (property === 'getTypeAtRange') {
          expressionTypeCalls++;
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as RegistrySession;
    const session = createTemplateAnalysisSession(proxy);
    await session.analyzeFile(fileName);
    assert.equal(extractionCalls, 1);
    assert.equal(expressionTypeCalls, 1);

    const position = source.indexOf('.count') + 2;
    await session.hoverProperty(fileName, position);
    await session.definitionProperty(fileName, position);
    await session.completeProperties(fileName, position);
    assert.equal(extractionCalls, 1);
    assert.equal(expressionTypeCalls, 1);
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
