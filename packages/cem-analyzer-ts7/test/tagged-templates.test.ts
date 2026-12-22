import assert from 'node:assert/strict';
import {test} from 'node:test';

import type {TaggedTemplateRecord} from '../src/contracts.js';
import {extractTaggedTemplates} from '../dist/templates/index.js';
import {forgetTaggedTemplateExtraction} from '../dist/embedded.js';
import {withSemanticTestProgram} from './semantic-test-program.js';

const project = {id: 'template-test', currentDirectory: '/virtual'};
const fileName = '/virtual/index.ts';

async function extract(source: string) {
  let result: TaggedTemplateRecord[] | undefined;
  await withSemanticTestProgram({[fileName]: source}, async ({program}) => {
    result = await extractTaggedTemplates({
      program,
      project,
      snapshotId: 'snapshot-test',
      fileName,
    });
  });
  assert.ok(result);
  return result;
}

test('extracts serializable static and interpolated tagged-template records', async () => {
  const source = [
    'declare const html: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;',
    "const first = 'one';",
    "const second = 'two';",
    'html`<p>Hello</p>`;',
    'html`<p title="a\\nb" data-first=${first}>${second}</p>`;',
  ].join('\n');
  const records = await extract(source);

  assert.equal(records.length, 2);
  assert.deepEqual(records[0], {
    projectId: project.id,
    snapshotId: 'snapshot-test',
    fileName,
    range: records[0]!.range,
    tag: {
      range: records[0]!.tag.range,
      text: 'html',
      declaration: records[0]!.tag.declaration,
    },
    staticSegments: [
      {
        rawRange: records[0]!.staticSegments[0]!.rawRange,
        rawText: '<p>Hello</p>',
        cookedText: '<p>Hello</p>',
      },
    ],
    expressions: [],
  });

  const interpolated = records[1]!;
  assert.deepEqual(
    interpolated.staticSegments.map((segment) => segment.rawText),
    ['<p title="a\\nb" data-first=', '>', '</p>']
  );
  assert.deepEqual(
    interpolated.staticSegments.map((segment) => segment.cookedText),
    ['<p title="a\nb" data-first=', '>', '</p>']
  );
  assert.deepEqual(
    interpolated.expressions.map((expression) => ({
      expression: source.slice(expression.range.start, expression.range.end),
      interpolation: source.slice(
        expression.interpolationRange.start,
        expression.interpolationRange.end
      ),
    })),
    [
      {expression: 'first', interpolation: '${first}'},
      {expression: 'second', interpolation: '${second}'},
    ]
  );

  for (const record of records) {
    assert.equal(record.projectId, project.id);
    assert.equal(record.snapshotId, 'snapshot-test');
    for (const segment of record.staticSegments) {
      assert.equal(
        source.slice(segment.rawRange.start, segment.rawRange.end),
        segment.rawText
      );
    }
    assert.deepEqual(JSON.parse(JSON.stringify(record)), record);
  }
});

test('extracts nested templates independently and never executes expressions', async () => {
  const source = [
    'declare const html: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;',
    'function fail(): string { throw new Error("must not execute"); }',
    'html`<div>${html`<span>${fail()}</span>`}</div>`;',
  ].join('\n');
  const records = await extract(source);

  assert.equal(records.length, 2);
  const outer = records.find((record) =>
    source.slice(record.range.start, record.range.end).startsWith('html`<div>')
  );
  const nested = records.find((record) =>
    source.slice(record.range.start, record.range.end).startsWith('html`<span>')
  );
  assert.ok(outer);
  assert.ok(nested);
  assert.equal(outer.expressions.length, 1);
  assert.equal(nested.expressions.length, 1);
  assert.equal(
    source.slice(
      outer.expressions[0]!.range.start,
      outer.expressions[0]!.range.end
    ),
    'html`<span>${fail()}</span>`'
  );
  assert.equal(
    source.slice(
      nested.expressions[0]!.range.start,
      nested.expressions[0]!.range.end
    ),
    'fail()'
  );
});

test('ordinary preparation adopts the first extraction for the same program and source', async (t) => {
  const source =
    'declare const html: any; html`<p>${html`<span>${1}</span>`}</p>`;';
  await withSemanticTestProgram({[fileName]: source}, async ({program}) => {
    const reads = t.mock.method(program, 'getSourceFile');
    const options = {program, project, snapshotId: 'snapshot-test', fileName};
    const registered: string[] = [];
    const [early, verified] = await Promise.all([
      extractTaggedTemplates({...options, retainForDiscovery: true}),
      extractTaggedTemplates({
        ...options,
        registerExpressionNode: ({start, end}) =>
          registered.push(source.slice(start, end)),
      }),
    ]);
    assert.deepEqual(early, verified);
    assert.deepEqual(registered, ['html`<span>${1}</span>`', '1']);
    assert.equal(reads.mock.callCount(), 1);
    await extractTaggedTemplates({...options, retainForDiscovery: true});
    forgetTaggedTemplateExtraction(program, fileName);
    await extractTaggedTemplates(options);
    assert.equal(reads.mock.callCount(), 3);
  });
});
