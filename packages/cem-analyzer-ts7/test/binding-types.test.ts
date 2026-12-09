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
declare const nullableBoolean: boolean | null | undefined;
declare const stringValue: string;
declare const anyValue: any;
declare const unknownValue: unknown;
declare const nullValue: null;
declare const fn: () => void;
declare const listener: {handleEvent(event: Event): void};
declare const badListener: {handleEvent: number};
declare const numberValue: number;
nullableBoolean;
booleanValue;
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
    const booleanValue = await referenceAt(session, 'booleanValue');
    const nullableBoolean = await referenceAt(session, 'nullableBoolean');
    const stringValue = await referenceAt(session, 'stringValue');
    const anyValue = await referenceAt(session, 'anyValue');
    const unknownValue = await referenceAt(session, 'unknownValue');

    assert.equal(
      await session.checkBooleanBinding(nullableBoolean, booleanValue),
      'compatible'
    );
    assert.equal(
      await session.checkBooleanBinding(stringValue, booleanValue),
      'incompatible-source'
    );
    assert.equal(
      await session.checkBooleanBinding(booleanValue, stringValue),
      'incompatible-target'
    );
    assert.equal(
      await session.checkBooleanBinding(anyValue, anyValue),
      'compatible'
    );
    assert.equal(
      await session.checkBooleanBinding(unknownValue, booleanValue),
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
        await session.checkEventListener(reference),
        compatibility,
        name
      );
    }
  } finally {
    await session.dispose();
  }
});
