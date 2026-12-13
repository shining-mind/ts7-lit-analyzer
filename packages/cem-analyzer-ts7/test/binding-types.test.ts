import assert from 'node:assert/strict';
import {test} from 'node:test';

import {
  createDiscoverySession,
  type DiscoverySession,
  type SemanticReference,
} from '../dist/index.js';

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
listener;
badListener;
numberValue;
`;

async function referenceAt(
  session: DiscoverySession,
  needle: string
): Promise<SemanticReference> {
  const position = source.lastIndexOf(`${needle};`);
  assert.notEqual(position, -1, needle);
  const reference = await session.getTypeAtPosition(fileName, position + 1);
  assert.ok(reference);
  return reference;
}

test('checker-backed boolean binding distinguishes source, target, any, and incomplete', async () => {
  const session = await createDiscoverySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [{fileName, text: source}],
  });

  try {
    assert.throws(
      () => session.getTemplateBindingSemantics('vanilla'),
      /unavailable/
    );
    const booleanValue = await referenceAt(session, 'booleanValue');
    const trueValue = await referenceAt(session, 'trueValue');
    const nullableBoolean = await referenceAt(session, 'nullableBoolean');
    const intersectionBoolean = await referenceAt(
      session,
      'intersectionBoolean'
    );
    const booleanParameter = await referenceAt(session, 'booleanParameter');
    const stringParameter = await referenceAt(session, 'stringParameter');
    const unconstrainedParameter = await referenceAt(
      session,
      'unconstrainedParameter'
    );
    const stringValue = await referenceAt(session, 'stringValue');
    const anyValue = await referenceAt(session, 'anyValue');
    const unknownValue = await referenceAt(session, 'unknownValue');

    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(nullableBoolean, booleanValue),
      'compatible'
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(intersectionBoolean, booleanValue),
      'compatible'
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(booleanParameter, booleanValue),
      'compatible'
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(booleanValue, booleanParameter),
      'compatible'
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(stringParameter, booleanValue),
      'incompatible-source'
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(unconstrainedParameter, booleanValue),
      'incomplete'
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(booleanValue, unconstrainedParameter),
      'incompatible-target'
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(booleanValue, trueValue),
      'compatible'
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(stringValue, booleanValue),
      'incompatible-source'
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(booleanValue, stringValue),
      'incompatible-target'
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(anyValue, anyValue),
      'compatible'
    );
    assert.equal(
      await session
        .getTemplateBindingSemantics('lit')
        .checkBooleanBinding(unknownValue, booleanValue),
      'incomplete'
    );
  } finally {
    await session.dispose();
  }
});

test('checker-backed event listener accepts callables, handleEvent, nullish, and any', async () => {
  const session = await createDiscoverySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [{fileName, text: source}],
  });

  try {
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
      const reference = await referenceAt(session, name);
      assert.equal(
        await session
          .getTemplateBindingSemantics('lit')
          .checkEventListener(reference),
        compatibility,
        name
      );
    }
  } finally {
    await session.dispose();
  }
});
