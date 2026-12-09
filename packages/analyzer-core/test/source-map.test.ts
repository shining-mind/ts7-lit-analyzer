import assert from 'node:assert/strict';
import {test} from 'node:test';

import type {
  TaggedTemplateRecord,
  TaggedTemplateSegment,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {
  buildVirtualTemplate,
  mapSourcePosition,
  mapVirtualPosition,
} from '../dist/template/source-map.js';

function record(
  staticSegments: TaggedTemplateSegment[],
  expressions: TaggedTemplateRecord['expressions'] = []
): TaggedTemplateRecord {
  return {
    projectId: 'project',
    snapshotId: 'snapshot',
    fileName: '/virtual/index.ts',
    range: {start: 0, end: 100},
    tag: {range: {start: 0, end: 4}, text: 'html'},
    staticSegments,
    expressions,
  };
}

function segment(
  rawText: string,
  cookedText: string | undefined,
  start = 10
): TaggedTemplateSegment {
  return {
    rawRange: {start, end: start + rawText.length},
    rawText,
    ...(cookedText === undefined ? {} : {cookedText}),
  };
}

test('maps ordinary runs and interpolation markers in both directions', () => {
  const template = record(
    [segment('<p>', '<p>'), segment('</p>', '</p>', 30)],
    [{range: {start: 22, end: 27}, interpolationRange: {start: 20, end: 29}}]
  );
  const document = buildVirtualTemplate(template, ['MARKER']);

  assert.equal(document.text, '<p>MARKER</p>');
  assert.deepEqual(document.issues, []);
  assert.deepEqual(mapVirtualPosition(document.mappings, 1), {
    mapping: document.mappings[0]!,
    sourcePosition: 11,
  });
  assert.deepEqual(mapSourcePosition(document.mappings, 12), {
    mapping: document.mappings[0]!,
    virtualPosition: 2,
  });

  const marker = mapVirtualPosition(document.mappings, 4);
  assert.equal(marker?.mapping.kind, 'interpolation');
  assert.deepEqual(marker?.mapping.sourceRange, {start: 20, end: 29});
  assert.deepEqual(marker?.mapping.expressionRange, {start: 22, end: 27});
  assert.equal(marker?.sourcePosition, undefined);

  const sourceMarker = mapSourcePosition(document.mappings, 24);
  assert.equal(sourceMarker?.mapping.kind, 'interpolation');
  assert.equal(sourceMarker?.virtualPosition, undefined);
});

test('maps supported escape families to their enclosing raw ranges', () => {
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
    const document = buildVirtualTemplate(
      record([segment(rawText, cookedText)]),
      []
    );
    assert.equal(document.text, cookedText, rawText);
    assert.equal(document.mappings.length, 1, rawText);
    assert.deepEqual(document.mappings[0], {
      kind: 'enclosing',
      sourceRange: {start: 10, end: 10 + rawText.length},
      virtualRange: {start: 0, end: cookedText.length},
    });
    assert.equal(
      mapVirtualPosition(document.mappings, 0)?.sourcePosition,
      undefined
    );
    assert.equal(
      mapSourcePosition(document.mappings, 10)?.mapping.kind,
      'enclosing'
    );
  }
});

test('maps CRLF and CR normalization without byte-based offsets', () => {
  const document = buildVirtualTemplate(
    record([segment('a\r\nb\rc', 'a\nb\nc')]),
    []
  );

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
        sourceRange: {start: 10, end: 11},
        virtualRange: {start: 0, end: 1},
      },
      {
        kind: 'enclosing',
        sourceRange: {start: 11, end: 13},
        virtualRange: {start: 1, end: 2},
      },
      {
        kind: 'exact',
        sourceRange: {start: 13, end: 14},
        virtualRange: {start: 2, end: 3},
      },
      {
        kind: 'enclosing',
        sourceRange: {start: 14, end: 15},
        virtualRange: {start: 3, end: 4},
      },
      {
        kind: 'exact',
        sourceRange: {start: 15, end: 16},
        virtualRange: {start: 4, end: 5},
      },
    ]
  );
  assert.equal(
    mapVirtualPosition(document.mappings, 1)?.mapping.kind,
    'enclosing'
  );
  assert.equal(
    mapSourcePosition(document.mappings, 12)?.mapping.kind,
    'enclosing'
  );
});

test('preserves UTF-16 ranges around non-BMP Unicode', () => {
  const document = buildVirtualTemplate(
    record([segment('😀.count', '😀.count')]),
    []
  );

  assert.equal(document.text.length, 8);
  assert.deepEqual(mapVirtualPosition(document.mappings, 3), {
    mapping: document.mappings[0]!,
    sourcePosition: 13,
  });
  assert.deepEqual(mapSourcePosition(document.mappings, 15), {
    mapping: document.mappings[0]!,
    virtualPosition: 5,
  });
});

test('maps omitted line continuations to virtual boundaries', () => {
  for (const rawText of ['a\\\nb', 'a\\\rb', 'a\\\r\nb']) {
    const document = buildVirtualTemplate(record([segment(rawText, 'ab')]), []);
    assert.equal(document.text, 'ab');
    const boundary = document.mappings.find(
      (mapping) => mapping.kind === 'boundary'
    );
    assert.ok(boundary);
    assert.deepEqual(boundary.sourceRange, {
      start: 11,
      end: 10 + rawText.length - 1,
    });
    assert.deepEqual(boundary.virtualRange, {start: 1, end: 1});
    assert.equal(mapSourcePosition(document.mappings, 11)?.mapping, boundary);
    assert.equal(
      mapSourcePosition(document.mappings, 11)?.virtualPosition,
      undefined
    );
    assert.equal(mapVirtualPosition(document.mappings, 1)?.mapping, boundary);
  }
});

test('reports unavailable cooked text without treating raw text as cooked', () => {
  const document = buildVirtualTemplate(
    record([segment('\\invalid', undefined)]),
    []
  );

  assert.equal(document.text, '');
  assert.deepEqual(document.mappings, []);
  assert.deepEqual(document.issues, [
    {
      code: 'cooked-text-unavailable',
      message: 'The cooked template segment is unavailable.',
      fileName: '/virtual/index.ts',
      range: {start: 10, end: 18},
    },
  ]);
});
