import assert from 'node:assert/strict';
import {test} from 'node:test';

import type {
  TaggedTemplateRecord,
  TaggedTemplateSegment,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {
  createExpressionMarkers,
  parseLitTemplate,
} from '../dist/template/lit-document.js';

function makeTemplate(
  staticText: readonly string[],
  expressionText: readonly string[]
): {record: TaggedTemplateRecord; source: string} {
  let source = '';
  const staticSegments: TaggedTemplateSegment[] = [];
  const expressions: TaggedTemplateRecord['expressions'] = [];

  for (let index = 0; index < staticText.length; index++) {
    const rawText = staticText[index]!;
    const rawStart = source.length;
    source += rawText;
    staticSegments.push({
      rawRange: {start: rawStart, end: source.length},
      rawText,
      cookedText: rawText,
    });

    const currentExpression = expressionText[index];
    if (currentExpression !== undefined) {
      const interpolationStart = source.length;
      source += '${';
      const expressionStart = source.length;
      source += currentExpression;
      expressions.push({
        range: {start: expressionStart, end: source.length},
        interpolationRange: {start: interpolationStart, end: source.length + 1},
      });
      source += '}';
    }
  }

  return {
    source,
    record: {
      projectId: 'project',
      snapshotId: 'snapshot',
      fileName: '/virtual/index.ts',
      range: {start: 0, end: source.length},
      tag: {range: {start: 0, end: 4}, text: 'html'},
      staticSegments,
      expressions,
    },
  };
}

test('uses collision-resistant deterministic expression markers', () => {
  const {record} = makeTemplate(['<p>__ts7_lit_0__', '</p>'], ['value']);
  const first = createExpressionMarkers(record);
  const second = createExpressionMarkers(record);

  assert.equal(first[0], second[0]);
  assert.notEqual(first[0], '__ts7_lit_0__');
  assert.equal(
    record.staticSegments[0]!.cookedText!.includes(first[0]!),
    false
  );

  const document = parseLitTemplate(record);
  assert.equal(document.bindings[0]?.expressionIndexes[0], 0);
});

test('parses multiple expression-only properties with original casing and exact ranges', () => {
  const {record, source} = makeTemplate(
    ['<counter-element .itemCount=', ' .count=', '></counter-element>'],
    ['first', 'second']
  );
  const document = parseLitTemplate(record);
  const properties = document.bindings.filter(
    (binding) => binding.kind === 'property'
  );

  assert.equal(document.issues.length, 0);
  assert.deepEqual(
    properties.map((binding) => ({
      name: binding.name,
      shape: binding.shape,
      element: binding.elementTagName,
      nameText: source.slice(binding.nameRange!.start, binding.nameRange!.end),
      expression: source.slice(
        binding.expressionRanges[0]!.start,
        binding.expressionRanges[0]!.end
      ),
    })),
    [
      {
        name: 'itemCount',
        shape: 'expression-only',
        element: 'counter-element',
        nameText: 'itemCount',
        expression: 'first',
      },
      {
        name: 'count',
        shape: 'expression-only',
        element: 'counter-element',
        nameText: 'count',
        expression: 'second',
      },
    ]
  );
});

test('parses boolean and event names without their modifiers', () => {
  const {record, source} = makeTemplate(
    ['<counter-element ?active=', ' @change=', '></counter-element>'],
    ['enabled', 'handler']
  );
  const document = parseLitTemplate(record);

  assert.deepEqual(
    document.bindings.map((binding) => ({
      kind: binding.kind,
      name: binding.name,
      shape: binding.shape,
      source: source.slice(binding.nameRange!.start, binding.nameRange!.end),
    })),
    [
      {
        kind: 'boolean-attribute',
        name: 'active',
        shape: 'expression-only',
        source: 'active',
      },
      {
        kind: 'event-listener',
        name: 'change',
        shape: 'expression-only',
        source: 'change',
      },
    ]
  );
});

test('keeps nested templates as independent documents', () => {
  const nested = makeTemplate(
    ['<counter-element .count=', '></counter-element>'],
    ['value']
  );
  const outer = makeTemplate(
    ['<div>', '</div>'],
    ['html`<counter-element .count=${value}></counter-element>`']
  );
  const outerDocument = parseLitTemplate(outer.record);
  const nestedDocument = parseLitTemplate(nested.record);

  assert.deepEqual(
    outerDocument.elements.map((element) => element.tagName),
    ['div']
  );
  assert.deepEqual(
    outerDocument.bindings.map((binding) => binding.kind),
    ['child']
  );
  assert.deepEqual(
    nestedDocument.elements.map((element) => element.tagName),
    ['counter-element']
  );
  assert.equal(nestedDocument.bindings[0]?.kind, 'property');
});

test('retains mixed and unsupported structures without semantic-ready shapes', () => {
  const {record} = makeTemplate(
    [
      '<counter-element .count="before ',
      ' after" title=',
      '><span>',
      '</span></counter-element>',
    ],
    ['count', 'title', 'child']
  );
  const document = parseLitTemplate(record);

  assert.deepEqual(
    document.bindings.map(({kind, shape}) => ({kind, shape})),
    [
      {kind: 'property', shape: 'mixed'},
      {kind: 'attribute', shape: 'expression-only'},
      {kind: 'child', shape: 'expression-only'},
    ]
  );
});

test('marks static-value uncertainty and returns immutable documents', () => {
  const {record} = makeTemplate(
    ['<', ' .count=', '></', '>'],
    ['tag', 'value', 'tag']
  );
  const document = parseLitTemplate(record, {
    uncertainExpressionIndexes: [0, 2],
  });

  assert.equal(
    document.issues.filter((issue) => issue.code === 'static-value-uncertainty')
      .length,
    2
  );
  assert.equal(Object.isFrozen(document), true);
  assert.equal(Object.isFrozen(document.bindings), true);
  assert.equal(Object.isFrozen(document.mappings), true);
});

test('tolerates incomplete markup and rejects implicit elements', () => {
  const incomplete = makeTemplate(['<counter-element .count=', ''], ['value']);
  const document = parseLitTemplate(incomplete.record);

  assert.equal(
    document.issues.some((issue) => issue.code === 'html-parse-error'),
    true
  );
  assert.equal(
    document.elements.some((element) =>
      ['html', 'head', 'body'].includes(element.tagName)
    ),
    false
  );
  assert.equal(
    document.bindings.some(
      (binding) => binding.kind === 'property' && binding.name === 'count'
    ),
    true
  );
});

test('keeps fallback bindings uncertain outside a parsed start tag', () => {
  const {record} = makeTemplate(['<p>plain text < .count=', ''], ['value']);
  const document = parseLitTemplate(record);
  const fallback = document.bindings.find(
    (binding) => binding.kind === 'property' && binding.name === 'count'
  );

  assert.ok(fallback);
  assert.equal(fallback.shape, 'unknown');
});
