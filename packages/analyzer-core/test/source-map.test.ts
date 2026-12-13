import assert from 'node:assert/strict';
import {test} from 'node:test';

import type {TaggedTemplateRecord} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {
  buildVirtualTemplate,
  createRegistrySession,
  mapSourcePosition,
  mapVirtualPosition,
} from '../dist/index.js';

async function extractTemplate(templateSource: string): Promise<{
  record: TaggedTemplateRecord;
  source: string;
}> {
  const fileName = '/virtual/index.ts';
  const source = [
    'declare const html: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;',
    templateSource,
  ].join('\n');
  const session = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [{fileName, text: source}],
  });

  try {
    const records = await session.extractTaggedTemplates(fileName);
    assert.equal(records.length, 1);
    return {record: records[0]!, source};
  } finally {
    await session.dispose();
  }
}

test('maps ordinary runs and interpolation markers in both directions', async () => {
  const {record, source} = await extractTemplate(
    ['declare const value: string;', 'html`<p>${value}</p>`;'].join('\n')
  );
  const document = buildVirtualTemplate(record, ['MARKER']);
  const staticStart = record.staticSegments[0]!.rawRange.start;
  const expression = record.expressions[0]!;

  assert.equal(document.text, '<p>MARKER</p>');
  assert.deepEqual(document.issues, []);
  assert.deepEqual(mapVirtualPosition(document.mappings, 1), {
    mapping: document.mappings[0]!,
    sourcePosition: staticStart + 1,
  });
  assert.deepEqual(mapSourcePosition(document.mappings, staticStart + 2), {
    mapping: document.mappings[0]!,
    virtualPosition: 2,
  });

  const marker = mapVirtualPosition(document.mappings, 4);
  assert.equal(marker?.mapping.kind, 'interpolation');
  assert.deepEqual(marker?.mapping.sourceRange, expression.interpolationRange);
  assert.deepEqual(marker?.mapping.expressionRange, expression.range);
  assert.equal(marker?.sourcePosition, undefined);

  const sourceMarker = mapSourcePosition(
    document.mappings,
    expression.range.start + 2
  );
  assert.equal(sourceMarker?.mapping.kind, 'interpolation');
  assert.equal(sourceMarker?.virtualPosition, undefined);
  assert.equal(
    source.slice(expression.range.start, expression.range.end),
    'value'
  );
});

test('maps supported escape families to their enclosing raw ranges', async () => {
  const cases = [
    ['\\n', '\n'],
    ['\\t', '\t'],
    ['\\"', '"'],
    ['\\\\', '\\'],
    ['\\x41', 'A'],
    ['\\u0041', 'A'],
    ['\\u{41}', 'A'],
    ['\\u{1F600}', '😀'],
  ] as const;

  for (const [rawText, cookedText] of cases) {
    const {record} = await extractTemplate(`html\`${rawText}\`;`);
    const segment = record.staticSegments[0]!;
    const document = buildVirtualTemplate(record, []);

    assert.equal(segment.rawText, rawText);
    assert.equal(segment.cookedText, cookedText);
    assert.equal(document.text, cookedText, rawText);
    assert.equal(document.mappings.length, 1, rawText);
    assert.deepEqual(document.mappings[0], {
      kind: 'enclosing',
      sourceRange: segment.rawRange,
      virtualRange: {start: 0, end: cookedText.length},
    });
    assert.equal(
      mapVirtualPosition(document.mappings, 0)?.sourcePosition,
      undefined
    );
    assert.equal(
      mapSourcePosition(document.mappings, segment.rawRange.start)?.mapping
        .kind,
      'enclosing'
    );
  }
});

test('maps CRLF and CR normalization without byte-based offsets', async () => {
  const {record} = await extractTemplate('html`a\r\nb\rc`;');
  const segment = record.staticSegments[0]!;
  const start = segment.rawRange.start;
  const document = buildVirtualTemplate(record, []);

  assert.equal(segment.rawText, 'a\r\nb\rc');
  assert.equal(segment.cookedText, 'a\nb\nc');
  assert.equal(document.text, 'a\nb\nc');
  assert.deepEqual(
    document.mappings.map((mapping) => ({
      kind: mapping.kind,
      sourceRange: mapping.sourceRange,
      virtualRange: mapping.virtualRange,
    })),
    [
      {
        kind: 'exact',
        sourceRange: {start, end: start + 1},
        virtualRange: {start: 0, end: 1},
      },
      {
        kind: 'enclosing',
        sourceRange: {start: start + 1, end: start + 3},
        virtualRange: {start: 1, end: 2},
      },
      {
        kind: 'exact',
        sourceRange: {start: start + 3, end: start + 4},
        virtualRange: {start: 2, end: 3},
      },
      {
        kind: 'enclosing',
        sourceRange: {start: start + 4, end: start + 5},
        virtualRange: {start: 3, end: 4},
      },
      {
        kind: 'exact',
        sourceRange: {start: start + 5, end: start + 6},
        virtualRange: {start: 4, end: 5},
      },
    ]
  );
  assert.equal(
    mapVirtualPosition(document.mappings, 1)?.mapping.kind,
    'enclosing'
  );
  assert.equal(
    mapSourcePosition(document.mappings, start + 2)?.mapping.kind,
    'enclosing'
  );
});

test('preserves UTF-16 ranges around non-BMP Unicode', async () => {
  const {record} = await extractTemplate('html`😀.count`;');
  const start = record.staticSegments[0]!.rawRange.start;
  const document = buildVirtualTemplate(record, []);

  assert.equal(document.text.length, 8);
  assert.deepEqual(mapVirtualPosition(document.mappings, 3), {
    mapping: document.mappings[0]!,
    sourcePosition: start + 3,
  });
  assert.deepEqual(mapSourcePosition(document.mappings, start + 5), {
    mapping: document.mappings[0]!,
    virtualPosition: 5,
  });
});

test('maps omitted line continuations to virtual boundaries', async () => {
  for (const rawText of ['a\\\nb', 'a\\\rb', 'a\\\r\nb']) {
    const {record} = await extractTemplate(`html\`${rawText}\`;`);
    const start = record.staticSegments[0]!.rawRange.start;
    const document = buildVirtualTemplate(record, []);

    assert.equal(document.text, 'ab');
    const boundary = document.mappings.find(
      (mapping) => mapping.kind === 'boundary'
    );
    assert.ok(boundary);
    assert.deepEqual(boundary.sourceRange, {
      start: start + 1,
      end: start + rawText.length - 1,
    });
    assert.deepEqual(boundary.virtualRange, {start: 1, end: 1});
    assert.equal(
      mapSourcePosition(document.mappings, start + 1)?.mapping,
      boundary
    );
    assert.equal(
      mapSourcePosition(document.mappings, start + 1)?.virtualPosition,
      undefined
    );
    assert.equal(mapVirtualPosition(document.mappings, 1)?.mapping, boundary);
  }
});

test('reports unavailable cooked text without treating raw text as cooked', async () => {
  const {record} = await extractTemplate('html`\\u{ZZ}`;');
  const segment = record.staticSegments[0]!;

  // Pinned TS7 reports invalid escapes as raw cooked text, so model the missing-cooked contract explicitly.
  const document = buildVirtualTemplate(
    {
      ...record,
      staticSegments: [{rawRange: segment.rawRange, rawText: segment.rawText}],
    },
    []
  );

  assert.equal(document.text, '');
  assert.deepEqual(document.mappings, []);
  assert.deepEqual(document.issues, [
    {
      code: 'cooked-text-unavailable',
      message: 'The cooked template segment is unavailable.',
      fileName: '/virtual/index.ts',
      range: segment.rawRange,
    },
  ]);
});

test('maps escaped UTF-16 surrogates as one cooked code unit each', async () => {
  const {record} = await extractTemplate('html`\\uD83D\\uDE00.count`;');
  const start = record.staticSegments[0]!.rawRange.start;
  const document = buildVirtualTemplate(record, []);

  assert.equal(document.text, '😀.count');
  assert.deepEqual(mapVirtualPosition(document.mappings, 3), {
    mapping: document.mappings.at(-1)!,
    sourcePosition: start + 13,
  });
  assert.deepEqual(mapSourcePosition(document.mappings, start + 13), {
    mapping: document.mappings.at(-1)!,
    virtualPosition: 3,
  });
});
