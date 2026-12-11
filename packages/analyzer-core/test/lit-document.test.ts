import assert from 'node:assert/strict';
import {test} from 'node:test';

import type {TaggedTemplateRecord} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {
  createExpressionMarkers,
  createRegistrySession,
  parseLitTemplate,
} from '../dist/index.js';

async function extractTemplates(templateSource: string): Promise<{
  records: TaggedTemplateRecord[];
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
    return {records: await session.extractTaggedTemplates(fileName), source};
  } finally {
    await session.dispose();
  }
}

test('uses collision-resistant deterministic expression markers', async () => {
  const {records} = await extractTemplates(
    [
      'declare const value: string;',
      'html`<p>__ts7_lit_0__${value}</p>`;',
    ].join('\n')
  );
  assert.equal(records.length, 1);
  const record = records[0]!;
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

test('parses multiple expression-only properties with original casing and exact ranges', async () => {
  const {records, source} = await extractTemplates(
    [
      'declare const first: string, second: string;',
      'html`<counter-element .itemCount=${first} .count=${second}></counter-element>`;',
    ].join('\n')
  );
  assert.equal(records.length, 1);
  const document = parseLitTemplate(records[0]!);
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

test('parses boolean and event names without their modifiers', async () => {
  const {records, source} = await extractTemplates(
    [
      'declare const enabled: boolean, handler: () => void;',
      'html`<counter-element ?active=${enabled} @change=${handler}></counter-element>`;',
    ].join('\n')
  );
  assert.equal(records.length, 1);
  const document = parseLitTemplate(records[0]!);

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

test('keeps nested templates as independent documents', async () => {
  const {records, source} = await extractTemplates(
    [
      'declare const value: number;',
      'html`<div>${html`<counter-element .count=${value}></counter-element>`}</div>`;',
    ].join('\n')
  );
  assert.equal(records.length, 2);
  const outer = records.find((record) =>
    source.slice(record.range.start, record.range.end).startsWith('html`<div>')
  );
  const nested = records.find((record) =>
    source
      .slice(record.range.start, record.range.end)
      .startsWith('html`<counter-element')
  );
  assert.ok(outer);
  assert.ok(nested);
  const outerDocument = parseLitTemplate(outer);
  const nestedDocument = parseLitTemplate(nested);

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

test('treats quoted single-expression modifiers as expression-only like Lit', async () => {
  const {records} = await extractTemplates(
    [
      'declare const count: number, active: boolean, handler: () => void;',
      'html`<counter-element .count="${count}" ?active=\'${active}\' @change="${handler}"></counter-element>`;',
    ].join('\n')
  );
  assert.equal(records.length, 1);
  const document = parseLitTemplate(records[0]!);

  assert.deepEqual(
    document.bindings.map(({kind, shape}) => ({kind, shape})),
    [
      {kind: 'property', shape: 'expression-only'},
      {kind: 'boolean-attribute', shape: 'expression-only'},
      {kind: 'event-listener', shape: 'expression-only'},
    ]
  );
});

test('retains mixed and unsupported structures without semantic-ready shapes', async () => {
  const {records} = await extractTemplates(
    [
      'declare const count: number, title: string, child: string;',
      'html`<counter-element .count="before ${count} after" title=${title}><span>${child}</span></counter-element>`;',
    ].join('\n')
  );
  assert.equal(records.length, 1);
  const document = parseLitTemplate(records[0]!);

  assert.deepEqual(
    document.bindings.map(({kind, shape}) => ({kind, shape})),
    [
      {kind: 'property', shape: 'mixed'},
      {kind: 'attribute', shape: 'expression-only'},
      {kind: 'child', shape: 'expression-only'},
    ]
  );
});

test('marks static-value uncertainty and returns immutable documents', async () => {
  const {records} = await extractTemplates(
    [
      'declare const tag: string, value: number;',
      'html`<${tag} .count=${value}></${tag}>`;',
    ].join('\n')
  );
  assert.equal(records.length, 1);
  const document = parseLitTemplate(records[0]!, {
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

test('tolerates incomplete markup and rejects implicit elements', async () => {
  const {records} = await extractTemplates(
    [
      'declare const value: number;',
      'html`<counter-element .count=${value}`;',
    ].join('\n')
  );
  assert.equal(records.length, 1);
  const document = parseLitTemplate(records[0]!);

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

test('keeps fallback bindings uncertain outside a parsed start tag', async () => {
  const {records} = await extractTemplates(
    [
      'declare const value: number;',
      'html`<p>plain text < .count=${value}`;',
    ].join('\n')
  );
  assert.equal(records.length, 1);
  const document = parseLitTemplate(records[0]!);
  const fallback = document.bindings.find(
    (binding) => binding.kind === 'property' && binding.name === 'count'
  );

  assert.ok(fallback);
  assert.equal(fallback.shape, 'unknown');
});
