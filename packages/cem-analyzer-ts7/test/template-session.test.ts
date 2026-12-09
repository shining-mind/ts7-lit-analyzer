import assert from 'node:assert/strict';
import {test} from 'node:test';

import {
  createDiscoverySession,
  type DiscoverySession,
  type SemanticReference,
} from '../dist/index.js';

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
const ordinary = 'value';
const staticLiteral = literal\`div\`;
const staticUnsafe = unsafeStatic('div');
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

    assert.equal(await session.mayBeLitStaticValue(ordinary), false);
    assert.equal(await session.mayBeLitStaticValue(staticLiteral), true);
    assert.equal(await session.mayBeLitStaticValue(staticUnsafe), true);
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
    assert.equal(session.isProjectSourceFile('/outside/secret.ts'), false);
    await assert.rejects(
      session.extractTaggedTemplates('/outside/secret.ts'),
      /project source/i
    );
  } finally {
    await session.dispose();
  }
});
