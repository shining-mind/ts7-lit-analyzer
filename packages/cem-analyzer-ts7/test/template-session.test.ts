import assert from 'node:assert/strict';
import {test} from 'node:test';

import {createDiscoverySession} from '../dist/index.js';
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

test('a repeated tag resolves once and subsequent extraction reuses only snapshot-local facts', async () => {
  const source =
    "import {html} from 'lit-html';\n" + 'html`<p>${1}</p>`;\n'.repeat(200);
  const session = await createDiscoverySession({
    ...options(source),
    collectTiming: true,
  });

  try {
    await session.resetTimingInfo();
    const initial = await session.extractTaggedTemplates(fileName);
    assert.equal(initial.length, 200);
    const cold = await session.getTimingInfo();
    assert.equal(cold.totals.requestCount, 5);
    assert.equal(
      cold.recentRequests.filter(
        (request) => request.method === 'getImmediateAliasedSymbol'
      ).length,
      1
    );
    initial[0].tag.text = 'mutated';
    initial[0].expressions.length = 0;

    await session.resetTimingInfo();
    const before = await session.getTimingInfo();
    const records = await session.extractTaggedTemplates(fileName);
    const after = await session.getTimingInfo();

    assert.equal(records.length, 200);
    assert.equal(after.totals.requestCount - before.totals.requestCount, 0);
    assert.equal(records[0].tag.text, 'html');
    assert.equal(records[0].expressions.length, 1);

    await session.update([{fileName, text: source.replaceAll('<p>', '<div>')}]);
    const updated = await session.extractTaggedTemplates(fileName);
    assert.notEqual(updated[0].snapshotId, records[0].snapshotId);
    assert.equal(updated[0].staticSegments[0].rawText, '<div>');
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
