import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {BindingContext} from '../packages/analyzer-core/dist/template/binding-context.js';
import {contextFor} from '../packages/analyzer-core/dist/project-context.js';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
  mapSourcePosition,
  mapVirtualPosition,
  type LazyRegistrySession,
  type TemplateAnalysisOptions,
} from '../packages/analyzer-core/dist/index.js';

const currentDirectory = fileURLToPath(
  new URL('fixtures/legacy/', import.meta.url)
);
const fileName = join(currentDirectory, 'src/documents.ts');
const other = join(currentDirectory, 'src/other.ts');
const component = join(currentDirectory, 'src/components.ts');
const components = `
  export class Demo extends HTMLElement {
    static properties = {readOnly: {attribute: 'is-read-only'}};
    count = 0;
    readOnly = false;
  }
  export class Peer extends HTMLElement { count = ''; }
  customElements.define('x-demo', Demo);
  customElements.define('x-peer', Peer);
`;

async function fixture(
  t: TestContext,
  text: string,
  eagerness: 'eager' | 'lazy' = 'eager',
  options: TemplateAnalysisOptions = {},
  sibling = 'export {};'
) {
  const registry = await createRegistrySession({
    currentDirectory,
    mode: 'standalone',
    eagerness,
    rootFiles: [fileName, other, component],
    files: [
      {fileName, text},
      {fileName: component, text: components},
      {fileName: other, text: sibling},
    ],
    compilerOptions: {strict: true, skipLibCheck: true},
  });
  t.after(() => registry.dispose());
  return {registry, session: createTemplateAnalysisSession(registry, options)};
}

test('explicit template names select one language per session and preserve canonical discoveries', async (t) => {
  const source = [
    "import {html as h, css as sheet, html as normal} from 'lit';",
    'function local(view: any, theme: any, html: any, css: any) {',
    'view`view`; theme.sheet`theme`; View`case`; other.view`suffix`; html`html`; css`css`; }',
    'h`override`; sheet`markup`; normal`normal`;',
  ].join('\n');
  const htmlTemplateTags = ['view', 'view', 'sheet'];
  const {registry, session} = await fixture(t, source, 'eager', {
    htmlTemplateTags,
    cssTemplateTags: ['theme.sheet', 'h'],
  });
  htmlTemplateTags.push('html');
  for (const name of ['', 'view()', 'a..b', ' a', 'a.*', 'a.', 'a b', '1x'])
    assert.throws(
      () => createTemplateAnalysisSession(registry, {htmlTemplateTags: [name]}),
      /template tag/
    );
  assert.throws(
    () =>
      createTemplateAnalysisSession(registry, {
        htmlTemplateTags: ['x'],
        cssTemplateTags: ['x'],
      }),
    /overlaps/
  );

  const first = await session.analyzeFile(fileName);
  assert.deepEqual(
    first.documents.map((doc) => doc.virtualText),
    ['view', 'markup', 'normal']
  );
  assert.deepEqual(
    first.cssDocuments.map((doc) => doc.virtualText),
    ['theme', 'override']
  );
  const second =
    await createTemplateAnalysisSession(registry).analyzeFile(fileName);
  assert.deepEqual(
    second.documents.map((doc) => doc.virtualText),
    ['override', 'normal']
  );
  assert.deepEqual(
    second.cssDocuments.map((doc) => doc.virtualText),
    ['markup']
  );
});

test('CSS from real Lit aliases stays opaque and does not enrich components', async (t) => {
  const source = [
    "import {css, css as c} from 'lit'; import * as lit from 'lit'; import {theme} from './other.js';",
    'css`a`; c`b`; lit.css`c`; theme`d`;',
    'function shadow(css: any){css`not-lit`;}',
    "css`<x-demo .count=${'bad'}></x-demo>${1}${2}% {${key}:${css`nested`}px}`;",
  ].join('\n');
  const {registry, session} = await fixture(
    t,
    source,
    'lazy',
    {rules: {'no-invalid-css': 'off'}},
    "export {css as theme} from 'lit';"
  );
  const result = await session.analyzeFile(fileName);
  assert.deepEqual(result.documents, []);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.issues, []);
  assert.equal(
    registry.current()?.byTagName('x-demo')?.memberConfigurations,
    undefined
  );
  assert.deepEqual(
    result.cssDocuments.map((doc) => doc.virtualText[0]),
    ['a', 'b', 'c', 'd', '<', 'n']
  );
  assert.deepEqual(
    result.cssDocuments[4].mappings
      .filter((m) => m.kind === 'interpolation')
      .map((m) => m.expressionIndex),
    [0, 1, 2, 3, 4]
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(result.cssDocuments)),
    result.cssDocuments
  );
  assert.ok(Object.isFrozen(result.cssDocuments[4].mappings[0].sourceRange));
});

for (const eagerness of ['eager', 'lazy'] as const) {
  test(`${eagerness} preserves HTML and CSS coordinates and bounds document reuse`, async (t) => {
    const source = [
      "import {css,html} from 'lit';",
      "html`<section><StYlE data-id='>' type='text/css'>😀\\u0061\r\n${1+\r\n 2}${3}%</stylex></STYLE></section><style>b</style><x-demo .count=${'bad'}></x-demo>`;",
      'css`${4+\r\n 5}${6}px`;',
    ].join('\r\n');
    const {registry, session} = await fixture(t, source, eagerness, {
      retentionBound: 0,
      rules: {'no-invalid-css': 'off'},
    });
    const result = await session.analyzeFile(fileName);
    const [html] = result.documents;
    const [style, b, css] = result.cssDocuments;
    assert.deepEqual(result.issues, []);
    assert.equal(result.diagnostics.length, 1);
    assert.equal(
      result.diagnostics[0].range.start,
      source.indexOf('.count') + 1
    );
    assert.equal(style.parentElementId, html.elements[1].elementId);
    assert.equal(b.virtualText, 'b');
    assert.equal(
      source.slice(style.sourceRange.start, style.sourceRange.end),
      '😀\\u0061\r\n${1+\r\n 2}${3}%</stylex>'
    );
    assert.ok(style.virtualText.startsWith('😀a\n'));
    for (const doc of [html, style, css]) {
      const first = doc.mappings.find((m) => m.expressionIndex === 0)!;
      const {start, end} = first.expressionRange!;
      assert.equal(
        source.slice(start, end),
        doc === css ? '4+\r\n 5' : '1+\r\n 2'
      );
      assert.equal(mapSourcePosition(doc.mappings, start + 2)?.mapping, first);
      assert.equal(
        mapVirtualPosition(doc.mappings, first.virtualRange.start)?.mapping,
        first
      );
      assert.equal(
        doc.mappings.find((m) => m.expressionIndex === 1)?.virtualRange.start,
        first.virtualRange.end
      );
    }

    const repeated = await session.analyzeFile(fileName);
    assert.equal(repeated.cssDocuments[0], style);
    assert.equal(repeated.cssDocuments[2], css);
    await assert.rejects(
      session.analyzeFile(fileName, {signal: AbortSignal.abort()})
    );
    assert.equal(session.current(), repeated);
    await registry.update([{fileName, text: '  ' + source}]);
    const shifted = await session.analyzeFile(fileName);
    assert.equal(
      shifted.cssDocuments[0].sourceRange.start,
      style.sourceRange.start + 2
    );
    await registry.removeOverlays([fileName]);
    const restored = await session.analyzeFile(fileName);
    assert.notEqual(restored.cssDocuments[0], style);
    assert.deepEqual(restored.cssDocuments[0], style);
    assert.notEqual(restored.documents[0], html);
  });
}

test('only closed HTML CSS style bodies supply regions', async (t) => {
  const source = [
    "import {html, css} from 'lit';",
    'html`<!--<style>ignore</style>--><textarea><style>ignore</style></textarea><script><style>ignore</style></script>',
    "<div style='a' data-x='<style>text</style>'></div><style lang='scss'>bad</style><style type='other'>bad</style>",
    "<style type=''>ok</style><style type=${unknown}>ambiguous</style><style>open`;",
    'css`\\unicode`;',
  ].join('\n');
  const {session} = await fixture(t, source);
  const result = await session.analyzeFile(fileName);
  assert.deepEqual(
    result.cssDocuments.map((doc) => doc.virtualText),
    ['ok', '']
  );
  assert.equal(
    result.issues.filter((i) => i.code === 'cooked-text-unavailable').length,
    1
  );
  assert.equal(
    result.issues.filter((i) => i.code === 'style-region-uncertain').length,
    2
  );
});

const staticImport =
  "import {html as view,literal as tag,unsafeStatic} from 'lit/static-html.js';";
test('static names use the existing registry, expression indexes and original member ranges', async (t) => {
  const source = [
    staticImport,
    'const name = tag`x-demo`;',
    'view`<${name} .readOnly=${1} ?is-read-only=${1} ?readonly=${true}></${name}>`;',
    'view`<x-demo .readOnly=${1} ?is-read-only=${1} ?readonly=${true}></x-demo>`;',
    "view`<${tag`x-demo`} .count=${'bad'}></${tag`x-demo`}>`;",
  ].join('\n');
  const {session} = await fixture(t, source, 'lazy', {
    htmlTemplateTags: ['view'],
  });
  const result = await session.analyzeFile(fileName);
  assert.deepEqual(
    result.issues.map((i) => i.code),
    ['unknown-template-member', 'unknown-template-member']
  );
  assert.deepEqual(
    result.diagnostics.map((d) => source.slice(d.range.start, d.range.end)),
    ['readOnly', 'is-read-only', 'readOnly', 'is-read-only', 'count']
  );
  const [doc, , direct] = result.documents;
  assert.equal(doc.elements[0].tagName, 'x-demo');
  assert.deepEqual(
    doc.bindings.map((b) => b.expressionIndexes),
    [[1], [2], [3]]
  );
  assert.deepEqual(
    direct.mappings
      .filter((m) => m.kind === 'static-name')
      .map((m) => m.expressionIndex),
    [0, 2]
  );
  const position = source.indexOf('.readOnly') + 2;
  const hover = await session.hoverProperty(fileName, position);
  assert.equal(hover?.typeText, 'boolean');
  assert.equal(hover?.range.start, position - 1);
  assert.equal(
    (await session.definitionProperty(fileName, position))?.target.fileName,
    component
  );
});

test('same-length changes outside static HTML invalidate the resolved target', async (t) => {
  const source = [
    staticImport,
    'const name = tag`x-demo`;',
    "view`<${name} .count=${'bad'}></${name}>`;",
  ].join('\n');
  const {session, registry} = await fixture(t, source);
  const first = await session.analyzeFile(fileName);
  assert.equal(first.diagnostics.length, 1);
  await registry.update([{fileName, text: source.replace('x-demo', 'x-peer')}]);
  const next = await session.analyzeFile(fileName);
  assert.deepEqual(next.diagnostics, []);
  assert.equal(next.documents[0].elements[0].tagName, 'x-peer');
  assert.equal(first.documents[0].elements[0].tagName, 'x-demo');
  await registry.removeOverlays([fileName]);
  assert.deepEqual(
    (await session.analyzeFile(fileName)).diagnostics,
    first.diagnostics
  );
});

test('unsupported static names suppress only the enclosing document', async (t) => {
  const source = [
    staticImport,
    'let mutable = tag`x-demo`; const wrapper={name: tag`x-demo`};',
    "function local(tag:any){view`<${tag`x-demo`} .count=${'bad'}></x-demo>`;}",
    ...[
      'mutable',
      'wrapper.name',
      "'x-demo'",
      'unsafeStatic("x-demo")',
      'tag`x-demo attr`',
      'tag`style`',
      'tag`x-peer`',
    ].map((expr) => 'view`<${' + expr + "} .count=${'bad'}></x-demo>`;"),
    "view`<x-${tag`demo`} .count=${'bad'}></x-demo>`;",
    "view`<!--<${tag`x-demo`}></x-demo>--><x-demo .count=${'bad'}></x-demo>`;",
    "view`<${mutable}>${view`<x-demo .count=${'bad'}></x-demo>`}</${mutable}>`;",
  ].join('\n');
  const {session} = await fixture(t, source);
  const result = await session.analyzeFile(fileName);
  assert.equal(result.documents.length, 12);
  for (const doc of result.documents.slice(0, -1)) {
    assert.ok(doc.hasStaticValueUncertainty, doc.virtualText);
    assert.ok(doc.issues.some((i) => i.code === 'static-value-uncertainty'));
  }
  assert.equal(result.diagnostics.length, 1);
  assert.equal(
    result.diagnostics[0].range.start,
    source.lastIndexOf('.count') + 1
  );
  assert.equal(
    await session.hoverProperty(fileName, source.indexOf('.count') + 1),
    undefined
  );
});

test('a late static name proof cannot replace the successor document', async (t) => {
  const source = [
    staticImport,
    'const name = tag`x-demo`;',
    "view`<${name} .count=${'bad'}></${name}>`;",
  ].join('\n');
  const {session, registry} = await fixture(t, source);
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const original = BindingContext.prototype.expressionNode;
  t.mock.method(
    BindingContext.prototype,
    'expressionNode',
    async function (
      this: BindingContext,
      range: Parameters<typeof original>[0]
    ) {
      const node = await original.call(this, range);
      started.resolve();
      await resume.promise;
      return node;
    },
    {times: 1}
  );
  const pending = session.analyzeFile(fileName);
  await started.promise;
  try {
    await registry.update([
      {fileName, text: source.replace('x-demo', 'x-peer')},
    ]);
    const current = await session.analyzeFile(fileName);
    assert.equal(current.documents[0].elements[0].tagName, 'x-peer');
    resume.resolve();
    await assert.rejects(pending, /superseded/);
    assert.equal(session.current(), current);
  } finally {
    resume.resolve();
  }
});

function edit(start: number, end: number, newText: string) {
  return {range: {start, end}, newText};
}

test('edit projection follows the supplied analysis across files and rejects foreign or old results', async (t) => {
  const source = "import {html} from 'lit';html`<p>xyz</p>`;";
  const {session, registry} = await fixture(t, source, 'eager', {}, source);
  const a = await session.analyzeFile(fileName);
  const b = await session.analyzeFile(other);
  const doc = a.documents[0];
  const edits = [edit(3, 6, 'abc')];
  const start = source.indexOf('xyz');
  assert.equal(session.current(), b);
  assert.deepEqual(await session.projectEdits(a, doc, edits), {
    ok: true,
    fileName,
    edits: [edit(start, start + 3, 'abc')],
  });
  assert.deepEqual(await session.projectEdits(a, b.documents[0], edits), {
    ok: false,
    reason: 'foreign',
  });
  assert.deepEqual(
    await createTemplateAnalysisSession(registry).projectEdits(a, doc, edits),
    {ok: false, reason: 'foreign'}
  );
  assert.deepEqual(await session.projectEdits({...a}, doc, edits), {
    ok: false,
    reason: 'foreign',
  });

  const controller = new AbortController();
  const pending = session.projectEdits(a, doc, edits, {
    signal: controller.signal,
  });
  controller.abort();
  assert.deepEqual(await pending, {ok: false, reason: 'cancelled'});
  await registry.update([{fileName, text: source + ' '}]);
  assert.deepEqual(await session.projectEdits(a, doc, edits), {
    ok: false,
    reason: 'stale',
  });
});

test('enriching B rejects A edits within one native snapshot', async (t) => {
  const {registry, session} = await fixture(
    t,
    "import {css} from 'lit';css`abc`;",
    'lazy',
    {},
    "import {html} from 'lit';html`<x-demo .count=${1}></x-demo>`;"
  );
  await (registry as LazyRegistrySession).collectScope([fileName, other]);
  const a = await session.analyzeFile(fileName);
  const b = await session.analyzeFile(other);
  assert.equal(a.snapshotId, b.snapshotId);
  assert.ok(b.generation > a.generation);
  assert.deepEqual(
    await session.projectEdits(a, a.cssDocuments[0], [edit(0, 1, 'X')]),
    {ok: false, reason: 'stale'}
  );
});

test('unsafe batches refuse every sibling and protect raw and synthesized boundaries', async (t) => {
  const source = [
    "import {html,css} from 'lit';",
    staticImport,
    'html`<p>ab😀\\u0062\r\nX${1}Y</p><x-demo .count=${1}/>`;',
    'view`<${tag`x-demo`} .count=${2}></x-demo>`;',
    'html`<style>abCD</style>`;',
    'css`a\\\nb`;',
    'css`\\unicode`;',
    'html`<style>unfinished`;',
    "view`<${unsafeStatic('x-demo')}></x-demo>`;",
  ].join('\n');
  const {session} = await fixture(t, source);
  const result = await session.analyzeFile(fileName);
  const [doc, staticDoc, parent, incomplete, uncertain] = result.documents;
  const [style, continuation, invalid] = result.cssDocuments;
  const marker = doc.mappings.find(
    (m) => m.kind === 'interpolation'
  )!.virtualRange;
  const boundary = doc.mappings.find(
    (m) => m.kind === 'boundary'
  )!.virtualRange;
  for (const bad of [
    [edit(-1, 0, '')],
    [edit(6, 5, '')],
    [edit(4.5, 5, '')],
    [edit(5, 10000, '')],
    [edit(3, 5, 'a'), edit(4, 5, 'b')],
    [edit(3, 3, 'a'), edit(3, 3, 'b')],
    [edit(6, 6, 'a')],
    [edit(7, 8, 'a')],
    [edit(8, 9, 'a')],
    [edit(marker.start - 1, marker.end + 1, '')],
    [edit(marker.start + 1, marker.start + 1, 'a')],
    [edit(boundary.start, boundary.end, '')],
    [edit(3, 4, '$'), edit(4, 5, '{')],
    [edit(3, 4, '`')],
    [edit(3, 4, '\\')],
    [edit(3, 4, '${')],
  ]) {
    const mapped = await session.projectEdits(result, doc, [
      edit(1, 2, 'q'),
      ...bad,
    ]);
    assert.equal(mapped.ok, false, JSON.stringify(bad));
    assert.ok(!('edits' in mapped));
  }
  assert.equal(
    (await session.projectEdits(result, staticDoc, [edit(1, 7, 'x-peer')])).ok,
    false
  );
  assert.equal(
    (await session.projectEdits(result, staticDoc, [edit(0, 1, '')])).ok,
    false
  );
  assert.equal(
    (await session.projectEdits(result, staticDoc, [edit(7, 7, '-suffix')])).ok,
    false
  );
  assert.equal(
    (await session.projectEdits(result, staticDoc, [edit(7, 7, ' ')])).ok,
    true
  );
  assert.equal(
    (await session.projectEdits(result, parent, [edit(7, 8, 'x')])).ok,
    false
  );
  assert.equal(
    (
      await session.projectEdits(result, style, [
        edit(0, 1, '</St'),
        edit(1, 2, 'Yle>'),
      ])
    ).ok,
    false
  );
  assert.equal(
    (await session.projectEdits(result, continuation, [edit(1, 1, 'x')])).ok,
    false
  );
  for (const unsafe of [invalid, incomplete, uncertain]) {
    assert.deepEqual(
      await session.projectEdits(result, unsafe, [edit(0, 0, 'x')]),
      {ok: false, reason: 'uncertain'}
    );
  }
});

test('mapped edits round trip through nested HTML, style and CSS with original expressions', async (t) => {
  let source = [
    "import {html,css} from 'lit';",
    'html`<main>😀\\u0041\r\n${html`<x-demo .coun=${1+\r\n 2}></x-demo>`}<style>.x{width:${3}px}</style></main>`;',
    'css`.a{color: ${color}}`;',
  ].join('\n');
  const {session, registry} = await fixture(t, source);
  for (const [which, token, change] of [
    [0, '<main>', '<main> '],
    [1, 'coun', 'count'],
    [2, 'width', 'height'],
    [3, 'color: ', 'color:'],
  ] as const) {
    const result = await session.analyzeFile(fileName);
    const doc = [...result.documents, ...result.cssDocuments][which];
    const index = doc.virtualText.indexOf(token);
    const selection = edit(index, index + token.length, change);
    const edits = [selection];
    if (which === 1) {
      const {start, end} = doc.mappings.find(
        (m) => m.kind === 'interpolation'
      )!.virtualRange;
      edits.push(edit(start, start, ' '), edit(end, end, ' '));
    }
    const projected = await session.projectEdits(
      result,
      doc,
      edits.toReversed()
    );
    assert.ok(projected.ok, JSON.stringify(projected));
    const before = source;
    for (const {range, newText} of projected.edits.toReversed()) {
      source = source.slice(0, range.start) + newText + source.slice(range.end);
    }
    const expected = before.replace(token, change);
    assert.equal(
      source,
      which === 1
        ? expected.replace('=${1+\r\n 2}>', '= ${1+\r\n 2} >')
        : expected
    );
    await registry.update([{fileName, text: source}]);
    const next = await session.analyzeFile(fileName);
    for (const current of [...next.documents, ...next.cssDocuments]) {
      for (const mapping of current.mappings) {
        const {start, end} = mapping.sourceRange;
        if (mapping.kind === 'exact')
          assert.equal(
            source.slice(start, end),
            current.virtualText.slice(
              mapping.virtualRange.start,
              mapping.virtualRange.end
            )
          );
        if (mapping.kind === 'interpolation')
          assert.equal(
            source.slice(start, end),
            '${' +
              source.slice(
                mapping.expressionRange!.start,
                mapping.expressionRange!.end
              ) +
              '}'
          );
      }
    }
  }
});

test('a replaced snapshot cannot publish pending edit projections', async (t) => {
  const source = "import {css} from 'lit'; css`color`;";
  const {session, registry} = await fixture(t, source);
  const a = await session.analyzeFile(fileName);
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  await contextFor(registry).read(registry.current()!, async ({program}) => {
    const original = program.getSourceFile.bind(program);
    t.mock.method(
      program,
      'getSourceFile',
      async (path: string) => {
        const file = await original(path);
        started.resolve();
        await resume.promise;
        return file;
      },
      {times: 1}
    );
  });
  const pending = session.projectEdits(a, a.cssDocuments[0], [
    edit(0, 5, 'background'),
  ]);
  await started.promise;
  try {
    await registry.update([{fileName, text: ' ' + source}]);
  } finally {
    resume.resolve();
  }
  assert.deepEqual(await pending, {ok: false, reason: 'stale'});
});

test('sibling style bodies retain distinct parent elements, absolute ranges and interpolation indexes', async (t) => {
  const count = 250;
  const source =
    "import {html} from 'lit'; html`" +
    Array.from(
      {length: count},
      (_, i) => '<style>.x-' + i + '{width:${' + i + '}px}</style>'
    ).join('') +
    '`;';
  const {session} = await fixture(t, source);
  const result = await session.analyzeFile(fileName);
  assert.deepEqual(result.issues, []);
  assert.equal(result.cssDocuments.length, count);
  for (const [index, style] of result.cssDocuments.entries()) {
    const mapping = style.mappings.find((m) => m.kind === 'interpolation')!;
    assert.equal(mapping.expressionIndex, index);
    assert.equal(
      style.parentElementId,
      result.documents[0].elements[index].elementId
    );
    assert.equal(
      source.slice(
        mapping.expressionRange!.start,
        mapping.expressionRange!.end
      ),
      String(index)
    );
    assert.equal(style.mappings[0].sourceRange.start, style.sourceRange.start);
    assert.equal(style.mappings.at(-1)?.sourceRange.end, style.sourceRange.end);
  }
});

test('style mappings preserve line continuations at both edges of the body', async (t) => {
  const continuation = '\\\r\n';
  const body = continuation + 'x' + continuation;
  const text = "import {html} from 'lit'; html`<style>" + body + '</style>`;';
  const {session} = await fixture(t, text);
  const result = await session.analyzeFile(fileName);
  const [style] = result.cssDocuments;
  assert.equal(style.virtualText, 'x');
  assert.equal(
    text.slice(style.sourceRange.start, style.sourceRange.end),
    body
  );
  for (const pos of [0, 1]) {
    const source =
      pos === 0 ? text.indexOf(body) : text.indexOf('</style>') - 1;
    const mapping = mapSourcePosition(style.mappings, source)?.mapping;
    assert.equal(mapping?.kind, 'boundary');
    assert.deepEqual(mapping.virtualRange, {start: pos, end: pos});
    assert.equal(
      (await session.projectEdits(result, style, [edit(pos, pos, 'a')])).ok,
      false
    );
  }
});

test('unavailable cooked text cannot turn a style body into HTML bindings', async (t) => {
  const text = [
    "import {html} from 'lit';",
    "html`<style>\\unicode${1}<x-demo .count=${'bad'}></x-demo></style>`;",
    "html`<x-demo .count=${'bad'}></x-demo>`;",
  ].join('\n');
  const {session} = await fixture(t, text);
  const result = await session.analyzeFile(fileName);
  assert.ok(
    result.issues.some((issue) => issue.code === 'cooked-text-unavailable')
  );
  assert.deepEqual(
    result.diagnostics.map(({range}) => range.start),
    [text.lastIndexOf('.count') + 1]
  );
  assert.deepEqual(
    await session.completeProperties(fileName, text.indexOf('.count') + 1),
    []
  );
  assert.equal(
    await session.hoverProperty(fileName, text.indexOf('.count') + 1),
    undefined
  );
});

test('Lit SVG uses canonical symbols and keeps nested namespaces and source offsets', async (t) => {
  const text = [
    "import {html, svg as icon} from 'lit';",
    "import * as lit from 'lit';",
    "import {drawing} from './other.js';",
    'const svg = String.raw;',
    'svg`<wrong/>`; const unrelated = `<wrong/>`;',
    'icon`<linearGradient/><use xlink:href="#g"/>`;',
    'lit.svg`<circle/>`;',
    'html`😀<svg viewBox="0 0 1 1"><foreignObject><x-demo><svg><path/></svg></x-demo></foreignObject><g>${drawing`<rect width=${1}/>`}</g></svg><a></a>`;',
  ].join('\n');
  const {session} = await fixture(
    t,
    text,
    'lazy',
    {},
    "export {svg as drawing} from 'lit';"
  );
  const {documents} = await session.analyzeFile(fileName);
  assert.deepEqual(
    documents.map((doc) =>
      doc.elements.map((el) => [el.tagName, el.namespace ?? 'html'])
    ),
    [
      [
        ['linearGradient', 'svg'],
        ['use', 'svg'],
      ],
      [['circle', 'svg']],
      [
        ['svg', 'svg'],
        ['foreignObject', 'svg'],
        ['x-demo', 'html'],
        ['svg', 'svg'],
        ['path', 'svg'],
        ['g', 'svg'],
        ['a', 'html'],
      ],
      [['rect', 'svg']],
    ]
  );
  assert.deepEqual(
    documents.flatMap((doc) =>
      doc.bindings
        .filter((item) => item.nameRange)
        .map(({nameRange, namespace}) => [
          text.slice(nameRange!.start, nameRange!.end),
          namespace,
        ])
    ),
    [
      ['xlink:href', 'svg'],
      ['viewBox', 'svg'],
      ['width', 'svg'],
    ]
  );
});

test('SVG markup queries preserve case, receiver, replacement and declaration ranges', async (t) => {
  const text = [
    "import {html, svg} from 'lit';",
    'const radius=2;',
    'html`😀<svg viewBox="0 0 1 1"><linearGradient></linearGradient><circle cx=${radius} cy="3" /></svg>`;',
    'html`<svg><foreignObject><bu`;',
    'html`<svg><foreignObject><svg><lin`;',
    'html`<svg><g/><`;',
    'svg`<circle c`;',
    'svg`<circle @cl`;',
    'svg`<circle .i`;',
    'svg`<linearGradient gradientU`;',
    'svg`<a .h`;',
    'html`<a .h`;',
    'html`<cir`;',
  ].join('\r\n');
  const {session} = await fixture(t, text, 'lazy', {strict: true});
  const at = (prefix: string) => text.indexOf(prefix) + prefix.length;
  for (const [prefix, typed, label, exclude] of [
    ['<foreignObject><bu', 'bu', 'button', 'circle'],
    ['<svg><lin', 'lin', 'linearGradient', 'button'],
    ['<g/><', '', 'circle', 'x-demo'],
    ['svg`<circle c', 'c', 'cx', 'd'],
    ['svg`<circle @cl', 'cl', 'click', 'cx'],
    ['svg`<circle .i', 'i', 'id', 'cx'],
    ['gradientU', 'gradientU', 'gradientUnits', 'viewBox'],
    ['html`<a .h', 'h', 'hidden', 'ownerSVGElement'],
    ['svg`<a .h', 'h', 'id', 'hidden'],
    ['html`<cir', 'cir', 'svg', 'circle'],
    ['<circle cx', 'cx', 'cx', 'cy'],
  ] as const) {
    const end = at(prefix);
    const items = await session.complete(fileName, end);
    assert.ok(
      !items.some((item) => item.label === exclude),
      prefix + ' excludes ' + exclude
    );
    const match = items.find((item) => item.label === label);
    assert.equal(match?.insertText, label, prefix);
    assert.deepEqual(match.range, {start: end - typed.length, end});
  }
  for (const [name, type] of [
    ['linearGradient', 'SVGLinearGradientElement'],
    ['viewBox', 'string'],
    ['cx', 'string'],
  ] as const) {
    const offset = at(name) - 1;
    const hover = await session.hover(fileName, offset);
    assert.equal(hover?.typeText, type, name);
    const definition = await session.definition(fileName, offset);
    assert.ok(definition?.target.identifierRange, name);
    assert.match(definition.target.fileName, /lib.dom.d.ts$/);
    assert.equal(
      text.slice(definition.originRange.start, definition.originRange.end),
      name
    );
    const {identifierRange} = definition.target;
    assert.equal(
      identifierRange.end - identifierRange.start,
      (type === 'string' ? name : type).length
    );
  }
  assert.deepEqual(await session.complete(fileName, at('cx=${rad')), []);
  assert.equal(await session.hover(fileName, at('cx=${rad')), undefined);
  assert.equal(
    (await session.hover(fileName, at('</linearG')))?.typeText,
    'SVGLinearGradientElement'
  );
});

test('static SVG only projects proven names and respects explicit language selection', async (t) => {
  const text = [
    "import {svg, literal, unsafeStatic} from 'lit/static-html.js';",
    "import {svg as wrapper} from 'lit';",
    'const shape=literal`linearGradient`;',
    'svg`<${shape} gradientUnits="userSpaceOnUse"/>`;',
    'svg`<${unsafeStatic("path")} .id=${1}/>`;',
    'wrapper`<button></button>`;',
  ].join('\n');
  const {session} = await fixture(t, text, 'lazy', {
    htmlTemplateTags: ['wrapper'],
  });
  const result = await session.analyzeFile(fileName);
  const [gradient, uncertain, html] = result.documents;
  assert.equal(gradient.elements[0]?.tagName, 'linearGradient');
  assert.equal(gradient.elements[0]?.namespace, 'svg');
  const start = gradient.virtualText.indexOf('userSpaceOnUse');
  const projection = await session.projectEdits(result, gradient, [
    edit(start, start + 'userSpaceOnUse'.length, 'objectBoundingBox'),
  ]);
  assert.equal(projection.ok, true);
  assert.equal(uncertain.hasStaticValueUncertainty, true);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(html.elements[0]?.namespace, undefined);
});

test('incomplete SVG names keep the following delimiter and closing namespace', async (t) => {
  const text = [
    "import {html, svg} from 'lit';",
    'html`<svg><circle c</svg><a .hidden=${true}></a>`;',
    'svg`<g><circle c</g>`;',
    'html`<svg><cir</svg>`;',
    'html`<svg><foreignObject><div></div></foreignObj`;',
    'svg`<desc>ok</de`;',
  ].join('\n');
  const {session} = await fixture(t, text, 'lazy', {strict: true});
  for (const [prefix, typed, label, suffix] of [
    ['<svg><circle c', 'c', 'cx', '</svg>'],
    ['<g><circle c', 'c', 'cx', '</g>'],
    ['<svg><cir</svg>', 'cir', 'circle', '</svg>'],
    ['</foreignObj', 'foreignObj', 'foreignObject', '`'],
    ['</de', 'de', 'desc', '`'],
  ] as const) {
    const end =
      text.indexOf(prefix) +
      prefix.length -
      (prefix.endsWith(suffix) ? suffix.length : 0);
    const items = await session.complete(fileName, end);
    assert.ok(!items.some((item) => item.label === 'button'));
    const item = items.find((item) => item.label === label);
    assert.ok(item, prefix);
    assert.deepEqual(item.range, {start: end - typed.length, end});
    const inserted = item.insertText + text.slice(item.range.end);
    assert.ok(inserted.startsWith(label + suffix), inserted);
  }

  assert.deepEqual((await session.analyzeFile(fileName)).diagnostics, []);
});

test('SVG title permits HTML children and reflected names link to the DOM', async (t) => {
  const text = [
    "import {html,svg} from 'lit';",
    'svg`<title><span id="ok">hi</span></title>`;',
    'html`<title><span id="raw">text</span></title>`;',
    'svg`<rect tabindex="0"/><use xlink:href="#shape"/>`;',
  ].join('\n');
  const {session} = await fixture(t, text);
  const title = text.indexOf('id="ok"') + 1;
  const raw = text.indexOf('id="raw"') + 1;
  assert.ok(
    (await session.complete(fileName, title)).some(
      (item) => item.label === 'id'
    )
  );
  assert.equal((await session.hover(fileName, title))?.typeText, 'string');
  assert.deepEqual(await session.complete(fileName, raw), []);
  assert.equal(await session.hover(fileName, raw), undefined);
  for (const [name, member] of [
    ['tabindex', 'tabIndex'],
    ['xlink:href', 'href'],
  ] as const) {
    const definition = await session.definition(
      fileName,
      text.indexOf(name) + 1
    );
    assert.ok(definition?.target.identifierRange);
    const {identifierRange} = definition.target;
    assert.equal(identifierRange.end - identifierRange.start, member.length);
    assert.equal(
      text.slice(definition.originRange.start, definition.originRange.end),
      name
    );
  }
});
