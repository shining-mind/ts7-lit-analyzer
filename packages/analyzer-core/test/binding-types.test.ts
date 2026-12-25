import assert from 'node:assert/strict';
import {test, vi} from 'vitest';

import {createRegistrySession, type RegistrySession} from '../dist/index.js';

import type {SnapshotAccess} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {Type} from 'typescript/async';
import {contextFor} from '../dist/project-context.js';
import {BindingContext} from '../dist/template/binding-context.js';
import {Targets} from '../dist/template/semantics/targets.js';
import {
  booleanBindingCompatibility,
  eventListenerCompatibility,
  mayBeLitStaticValue,
} from '../dist/template/lit-binding.js';

const fileName = '/virtual/index.ts';
const source = `
declare const booleanValue: boolean;
declare const trueValue: true;
declare const nullableBoolean: boolean | null | undefined;
declare const intersectionBoolean: boolean & {};
declare const stringValue: string;
declare const anyValue: any;
declare const unknownValue: unknown;
declare const nullValue: null;
declare const fn: () => void;
declare const broad: Function;
declare const method: {handleEvent: Function};
declare const listener: {handleEvent(event: Event): void};
declare const badListener: {handleEvent: number};
declare const numberValue: number;
function acceptBoolean<T extends boolean>(booleanParameter: T) {
  booleanParameter;
}
function acceptString<T extends string>(stringParameter: T) {
  stringParameter;
}
function acceptUnknown<T>(unconstrainedParameter: T) {
  unconstrainedParameter;
}
nullableBoolean;
intersectionBoolean;
booleanValue;
trueValue;
stringValue;
anyValue;
unknownValue;
nullValue;
fn;
broad;
method;
listener;
badListener;
numberValue;
`;

async function referenceAt(
  access: SnapshotAccess,
  session: RegistrySession,
  position: number
): Promise<Type> {
  assert.notEqual(position, -1);
  const reference = await session.getTypeAtPosition(fileName, position + 1);
  assert.ok(reference);
  return access.resolveType(reference);
}

test('checker-backed boolean binding distinguishes source, target, any, and incomplete', async () => {
  const session = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [{fileName, text: source}],
  });

  try {
    await contextFor(session).read(await session.collect(), async (access) => {
      const lookup = (needle: string) =>
        referenceAt(access, session, source.lastIndexOf(`${needle};`));
      assert.ok(!('getTemplateBindingSemantics' in session));
      const booleanValue = await lookup('booleanValue');
      const trueValue = await lookup('trueValue');
      const nullableBoolean = await lookup('nullableBoolean');
      const intersectionBoolean = await lookup('intersectionBoolean');
      const booleanParameter = await lookup('booleanParameter');
      const stringParameter = await lookup('stringParameter');
      const unconstrainedParameter = await lookup('unconstrainedParameter');
      const stringValue = await lookup('stringValue');
      const anyValue = await lookup('anyValue');
      const unknownValue = await lookup('unknownValue');

      assert.equal(
        await booleanBindingCompatibility(nullableBoolean, booleanValue),
        'compatible'
      );
      assert.equal(
        await booleanBindingCompatibility(intersectionBoolean, booleanValue),
        'compatible'
      );
      assert.equal(
        await booleanBindingCompatibility(booleanParameter, booleanValue),
        'compatible'
      );
      assert.equal(
        await booleanBindingCompatibility(booleanValue, booleanParameter),
        'compatible'
      );
      assert.equal(
        await booleanBindingCompatibility(stringParameter, booleanValue),
        'incompatible-source'
      );
      assert.equal(
        await booleanBindingCompatibility(unconstrainedParameter, booleanValue),
        'incomplete'
      );
      assert.equal(
        await booleanBindingCompatibility(booleanValue, unconstrainedParameter),
        'incompatible-target'
      );
      assert.equal(
        await booleanBindingCompatibility(booleanValue, trueValue),
        'compatible'
      );
      assert.equal(
        await booleanBindingCompatibility(stringValue, booleanValue),
        'incompatible-source'
      );
      assert.equal(
        await booleanBindingCompatibility(booleanValue, stringValue),
        'incompatible-target'
      );
      assert.equal(
        await booleanBindingCompatibility(anyValue, anyValue),
        'compatible'
      );
      assert.equal(
        await booleanBindingCompatibility(unknownValue, booleanValue),
        'incomplete'
      );
    });
  } finally {
    await session.dispose();
  }
});

test('checker-backed event listener accepts callables, handleEvent, nullish, and any', async () => {
  const session = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [{fileName, text: source}],
  });

  try {
    const view = await session.collect();
    await contextFor(session).read(view, async (access) => {
      const targets = new Targets({
        view,
        registry: session,
        checks: new BindingContext(access, '/virtual', fileName),
        options: undefined,
      });

      const resolve = vi.spyOn(access.checker, 'resolveName');
      const functionLookups = () =>
        resolve.mock.calls.filter(([name]) => name === 'Function').length;
      const lookup = (needle: string) =>
        referenceAt(access, session, source.lastIndexOf(`${needle};`));
      const expected = new Map([
        ['fn', 'compatible'],
        ['listener', 'compatible'],
        ['nullValue', 'compatible'],
        ['anyValue', 'compatible'],
        ['badListener', 'incompatible'],
        ['numberValue', 'incompatible'],
        ['unknownValue', 'incomplete'],
      ]);

      for (const [name, compatibility] of expected) {
        const reference = await lookup(name);
        assert.equal(
          await eventListenerCompatibility(targets, reference),
          compatibility,
          name
        );
      }

      assert.equal(functionLookups(), 0);
      for (const name of ['broad', 'method']) {
        assert.equal(
          await eventListenerCompatibility(targets, await lookup(name)),
          'compatible',
          name
        );
      }

      assert.equal(functionLookups(), 1);
    });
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
  const session = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [
      {fileName, text: source},
      {
        fileName: '/virtual/node_modules/lit-html/static.d.ts',
        text: 'export interface StaticValue { _$litStatic$: string; }',
      },
      {
        fileName: '/virtual/node_modules/lit/static-html.d.ts',
        text: `
      import type {StaticValue} from 'lit-html/static.js';
      export declare function literal(strings: TemplateStringsArray): StaticValue;
      export declare function unsafeStatic(value: string): StaticValue;
      export declare function html(strings: TemplateStringsArray,...values:unknown[]): unknown;
    `,
      },
      {
        fileName: '/virtual/node_modules/lit/index.d.ts',
        text: "export {html} from './static-html.js';",
      },
    ],
  });

  try {
    await contextFor(session).read(await session.collect(), async (access) => {
      const lookup = (needle: string) =>
        referenceAt(access, session, source.indexOf(needle));
      const ordinary = await lookup('ordinary}</p>');
      const staticLiteral = await lookup('staticLiteral}>');
      const staticUnsafe = await lookup('staticUnsafe}</p>');
      const aliasValue = await lookup('aliasValue;');
      const extendedValue = await lookup('extendedValue;');
      const intersectionValue = await lookup('intersectionValue;');
      const staticParameter = await lookup('staticParameter;');
      const ordinaryParameter = await lookup('ordinaryParameter;');
      const unconstrainedParameter = await lookup('unconstrainedParameter;');
      const conditionalStaticParameter = await lookup(
        'conditionalStaticParameter;'
      );
      const conditionalStringParameter = await lookup(
        'conditionalStringParameter;'
      );

      assert.equal(await mayBeLitStaticValue(access.checker, ordinary), false);
      assert.equal(
        await mayBeLitStaticValue(access.checker, staticLiteral),
        true
      );
      assert.equal(
        await mayBeLitStaticValue(access.checker, staticUnsafe),
        true
      );
      assert.equal(await mayBeLitStaticValue(access.checker, aliasValue), true);
      assert.equal(
        await mayBeLitStaticValue(access.checker, extendedValue),
        true
      );
      assert.equal(
        await mayBeLitStaticValue(access.checker, intersectionValue),
        true
      );
      assert.equal(
        await mayBeLitStaticValue(access.checker, staticParameter),
        true
      );
      assert.equal(
        await mayBeLitStaticValue(access.checker, ordinaryParameter),
        false
      );
      assert.equal(
        await mayBeLitStaticValue(access.checker, unconstrainedParameter),
        true
      );
      assert.equal(
        await mayBeLitStaticValue(access.checker, conditionalStaticParameter),
        true
      );
      assert.equal(
        await mayBeLitStaticValue(access.checker, conditionalStringParameter),
        false
      );
    });
  } finally {
    await session.dispose();
  }
});
