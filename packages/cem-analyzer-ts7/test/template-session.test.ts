import assert from 'node:assert/strict';
import {test} from 'node:test';

import {
  createDiscoverySession,
  type DiscoverySession,
  type SemanticReference,
} from '../dist/index.js';
import type {SnapshotFactory} from '../dist/session/snapshot-factory.js';

const fileName = '/virtual/index.ts';
const dependencyFileName = '/virtual/node_modules/dependency/index.d.ts';
const packageFiles = {
  '/virtual/node_modules/lit-html/package.json': JSON.stringify({
    name: 'lit-html',
    type: 'module',
    exports: {
      '.': './index.d.ts',
      './static.js': './static.d.ts',
    },
  }),
  '/virtual/node_modules/lit-html/index.d.ts':
    'export declare const html: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;\n',
  '/virtual/node_modules/lit-html/static.d.ts': `
import {html as coreHtml} from './index.js';
export interface StaticValue { _$litStatic$: string; }
export declare const literal: (strings: TemplateStringsArray, ...values: unknown[]) => StaticValue;
export declare const unsafeStatic: (value: string) => StaticValue;
export declare const html: typeof coreHtml;
`,
  '/virtual/node_modules/lit/package.json': JSON.stringify({
    name: 'lit',
    type: 'module',
    exports: {
      '.': './index.d.ts',
      './static-html.js': './static-html.d.ts',
    },
  }),
  '/virtual/node_modules/lit/index.d.ts': "export {html} from 'lit-html';\n",
  '/virtual/node_modules/lit/static-html.d.ts':
    "export {html, literal, unsafeStatic} from 'lit-html/static.js';\n",
  [dependencyFileName]: 'export declare const value: string;\n',
  '/virtual/node_modules/dependency/package.json': JSON.stringify({
    name: 'dependency',
    type: 'module',
    exports: './index.d.ts',
  }),
};

function options(text: string) {
  return {
    mode: 'standalone' as const,
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [
      {fileName, text},
      ...Object.entries(packageFiles).map(([fileName, text]) => ({
        fileName,
        text,
      })),
    ],
  };
}

async function referenceAt(
  session: DiscoverySession,
  source: string,
  needle: string
): Promise<SemanticReference> {
  const position = source.indexOf(needle);
  assert.notEqual(position, -1);
  const reference = await session.getTypeAtPosition(fileName, position + 1);
  assert.ok(reference);
  return reference;
}

test('session resolves canonical ordinary and static Lit tag identities', async () => {
  const source = `
import {html as direct} from 'lit-html';
import {html as renamed} from 'lit';
import * as lit from 'lit';
import {html as reexported} from './barrel.js';
import {html as broken} from './missing.js';
import {html as staticHtml} from 'lit/static-html.js';
function html(strings: TemplateStringsArray) { return strings; }
direct\`<p></p>\`;
renamed\`<p></p>\`;
lit.html\`<p></p>\`;
reexported\`<p></p>\`;
broken\`<p></p>\`;
staticHtml\`<p></p>\`;
html\`<p></p>\`;
`;
  const session = await createDiscoverySession({
    ...options(source),
    files: [
      ...options(source).files,
      {
        fileName: '/virtual/barrel.ts',
        text: "export {html} from './middle.js';\n",
      },
      {
        fileName: '/virtual/middle.ts',
        text: "export {html} from 'lit';\n",
      },
    ],
  });

  try {
    const records = await session.extractTaggedTemplates(fileName);
    assert.deepEqual(
      records.map((record) => ({
        fileName: record.tag.declaration?.fileName,
        unresolvedAlias: record.tag.unresolvedAlias,
      })),
      [
        {
          fileName: '/virtual/node_modules/lit-html/index.d.ts',
          unresolvedAlias: undefined,
        },
        {
          fileName: '/virtual/node_modules/lit-html/index.d.ts',
          unresolvedAlias: undefined,
        },
        {
          fileName: '/virtual/node_modules/lit-html/index.d.ts',
          unresolvedAlias: undefined,
        },
        {
          fileName: '/virtual/node_modules/lit-html/index.d.ts',
          unresolvedAlias: undefined,
        },
        {fileName: undefined, unresolvedAlias: true},
        {
          fileName: '/virtual/node_modules/lit-html/static.d.ts',
          unresolvedAlias: undefined,
        },
        {fileName, unresolvedAlias: undefined},
      ]
    );
    assert.equal(records[0]?.tag.declaration?.package?.name, 'lit-html');
    assert.equal(records[5]?.tag.declaration?.package?.name, 'lit-html');
    assert.equal(records[6]?.tag.declaration?.package, undefined);
  } finally {
    await session.dispose();
  }
});

test('session detects possible static values from real checker types', async () => {
  const source = `
import {html} from 'lit';
import {html as staticHtml, literal, unsafeStatic} from 'lit/static-html.js';
import type {StaticValue} from 'lit-html/static.js';
type StaticAlias = StaticValue;
interface ExtendedStatic extends StaticValue {}
declare const aliasValue: StaticAlias;
declare const extendedValue: ExtendedStatic;
declare const intersectionValue: StaticValue & {readonly extra?: string};
function acceptStatic<T extends StaticValue>(staticParameter: T) {
  staticParameter;
}
function acceptString<T extends string>(ordinaryParameter: T) {
  ordinaryParameter;
}
function acceptUnknown<T>(unconstrainedParameter: T) {
  unconstrainedParameter;
}
function acceptConditionalStatic<T extends StaticValue>(
  conditionalStaticParameter: T extends StaticValue ? T : string
) {
  conditionalStaticParameter;
}
function acceptConditionalString<T extends string>(
  conditionalStringParameter: T extends string ? T : number
) {
  conditionalStringParameter;
}
const ordinary = 'value';
const staticLiteral = literal\`div\`;
const staticUnsafe = unsafeStatic('div');
aliasValue;
extendedValue;
intersectionValue;
html\`<p>\${ordinary}</p>\`;
staticHtml\`<\${staticLiteral}></\${staticLiteral}>\`;
staticHtml\`<p>\${staticUnsafe}</p>\`;
`;
  const session = await createDiscoverySession(options(source));

  try {
    const ordinary = await referenceAt(session, source, 'ordinary}</p>');
    const staticLiteral = await referenceAt(session, source, 'staticLiteral}>');
    const staticUnsafe = await referenceAt(
      session,
      source,
      'staticUnsafe}</p>'
    );
    const aliasValue = await referenceAt(session, source, 'aliasValue;');
    const extendedValue = await referenceAt(session, source, 'extendedValue;');
    const intersectionValue = await referenceAt(
      session,
      source,
      'intersectionValue;'
    );
    const staticParameter = await referenceAt(
      session,
      source,
      'staticParameter;'
    );
    const ordinaryParameter = await referenceAt(
      session,
      source,
      'ordinaryParameter;'
    );
    const unconstrainedParameter = await referenceAt(
      session,
      source,
      'unconstrainedParameter;'
    );
    const conditionalStaticParameter = await referenceAt(
      session,
      source,
      'conditionalStaticParameter;'
    );
    const conditionalStringParameter = await referenceAt(
      session,
      source,
      'conditionalStringParameter;'
    );

    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .mayBeStaticValue(ordinary),
      false
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .mayBeStaticValue(staticLiteral),
      true
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .mayBeStaticValue(staticUnsafe),
      true
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .mayBeStaticValue(aliasValue),
      true
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .mayBeStaticValue(extendedValue),
      true
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .mayBeStaticValue(intersectionValue),
      true
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .mayBeStaticValue(staticParameter),
      true
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .mayBeStaticValue(ordinaryParameter),
      false
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .mayBeStaticValue(unconstrainedParameter),
      true
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .mayBeStaticValue(conditionalStaticParameter),
      true
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .mayBeStaticValue(conditionalStringParameter),
      false
    );
  } finally {
    await session.dispose();
  }
});

test('session normalizes relative paths for exact-range type queries', async () => {
  const source = `
declare const html: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;
declare const value: string;
html\`<p>\${value}</p>\`;
`;
  const session = await createDiscoverySession(options(source));

  try {
    const records = await session.extractTaggedTemplates('index.ts');
    const expression = records[0]?.expressions[0];
    assert.ok(expression);
    const reference = await session.getTypeAtRange(
      'index.ts',
      expression.range
    );
    assert.ok(reference);
    assert.equal(await session.getTypeText(reference), 'string');
  } finally {
    await session.dispose();
  }
});

test('session rejects dependency templates and pre-cancelled extraction', async () => {
  const source = "import {html} from 'lit';\nhtml`<p>Hello</p>`;\n";
  const session = await createDiscoverySession(options(source));

  try {
    await assert.rejects(
      session.extractTaggedTemplates(dependencyFileName),
      /dependency|analysis input/i
    );
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      session.extractTaggedTemplates(fileName, {signal: controller.signal}),
      /abort/i
    );
  } finally {
    await session.dispose();
  }
});

test('session identifies and rejects non-project template sources', async () => {
  const source = "import {html} from 'lit';\nhtml`<p>Hello</p>`;\n";
  const session = await createDiscoverySession({
    ...options(source),
    eagerness: 'lazy',
  });

  try {
    assert.equal(session.isProjectSourceFile(fileName), true);
    assert.throws(
      () => session.isProjectSourceFile('/outside/secret.ts'),
      /not initialized/i
    );
    await assert.rejects(
      session.extractTaggedTemplates('/outside/secret.ts'),
      /project source/i
    );
  } finally {
    await session.dispose();
  }
});

test('warm extraction resolves a repeated tag symbol only once', async () => {
  const source =
    "import {html} from 'lit-html';\n" + 'html`<p>${1}</p>`;\n'.repeat(200);
  const session = await createDiscoverySession({
    ...options(source),
    collectTiming: true,
  });

  try {
    assert.equal((await session.extractTaggedTemplates(fileName)).length, 200);
    await session.resetTimingInfo();
    const before = await session.getTimingInfo();
    const records = await session.extractTaggedTemplates(fileName);
    const after = await session.getTimingInfo();

    assert.equal(records.length, 200);
    assert.equal(after.totals.requestCount - before.totals.requestCount, 3);
  } finally {
    await session.dispose();
  }
});

test('eager member collection queries the readonly flag once per field', async () => {
  const source =
    'export class CounterElement extends HTMLElement { count: number = 0; }\n' +
    "customElements.define('counter-element', CounterElement);\n";
  const session = await createDiscoverySession({
    ...options(source),
    collectTiming: true,
  });

  try {
    await session.resetTimingInfo();
    await session.collect();
    const timing = await session.getTimingInfo();
    assert.equal(
      timing.recentRequests.filter(
        (request) => request.method === 'isReadonlySymbol'
      ).length,
      1
    );
  } finally {
    await session.dispose();
  }
});

test('overlay changes during cold validation discard stale program state', async () => {
  const localFile = '/virtual/local.ts';
  const initial = [
    "import './local.js';",
    'declare const html: (strings: TemplateStringsArray) => unknown;',
    'html`<p>old</p>`;',
  ].join('\n');
  const edited = initial
    .replace("import './local.js';", 'export {};')
    .replace('old', 'edited');
  const session = await createDiscoverySession({
    ...options(initial),
    eagerness: 'lazy',
    files: [
      ...options(initial).files,
      {fileName: localFile, text: 'export const local = 1;'},
    ],
  });
  const internals = session as unknown as {snapshots: SnapshotFactory};
  const snapshots = internals.snapshots;
  const sourceFiles = snapshots.sourceFiles.bind(snapshots);
  const createInitialProgram = snapshots.createInitialProgram.bind(snapshots);
  const disposals = new Map<string, number>();
  let notifyStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    notifyStarted = resolve;
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  snapshots.sourceFiles = async (snapshot) => {
    const files = await sourceFiles(snapshot);
    notifyStarted();
    await gate;
    return files;
  };
  snapshots.createInitialProgram = async (overlays) => {
    const initial = await createInitialProgram(overlays);
    const dispose = initial.snapshot.dispose.bind(initial.snapshot);
    const id = String(initial.snapshot.id);
    initial.snapshot.dispose = async () => {
      disposals.set(id, (disposals.get(id) ?? 0) + 1);
      return dispose();
    };
    return initial;
  };

  try {
    const pending = session.validateProjectSourceFile(localFile);
    await started;
    await session.update([{fileName, text: edited}]);
    release();

    assert.equal(await pending, true);
    assert.throws(
      () => session.isProjectSourceFile(localFile),
      /not initialized/i
    );
    assert.equal(await session.validateProjectSourceFile(localFile), false);
    assert.equal(session.isProjectSourceFile(localFile), false);

    const [record] = await session.extractTaggedTemplates(fileName);
    assert.ok(record);
    assert.equal(record.staticSegments[0]?.cookedText, '<p>edited</p>');
  } finally {
    release();
    await session.dispose();
  }

  assert.equal(disposals.size, 2);
  assert.deepEqual([...disposals.values()], [1, 1]);
});
