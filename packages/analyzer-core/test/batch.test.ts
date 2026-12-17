import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {
  AnalysisCapability,
  capabilityStatus,
  createRegistrySession,
  createTemplateAnalysisSession,
  type LazyRegistrySession,
  type TemplateAnalysisSession,
  type TemplateAnalysisResult,
} from '@ts7-lit-analyzer/analyzer-core';
import {TemplateAnalysisSessionImpl} from '../dist/template/analysis.js';
import {TemplateDocumentsCache} from '../dist/template/documents.js';
import {builtins} from '../dist/template/rules/builtins.js';
import type {RuleContext} from '../dist/template/rule-engine/context.js';

const tags = {htmlTemplateTags: ['html'], cssTemplateTags: ['css']};
const names = ['a', 'b', 'c', 'd', 'e', 'f'].map(
  (name) => '/app/' + name + '.ts'
);
const [a, b, c, d, e] = names;
const declaration = '/app/cards.ts';
const config = '/app/config.ts';
const dependency = '/app/node_modules/widgets/index.d.ts';

function source(tag: string, value: string) {
  return [
    "import './cards.js'; import 'widgets';",
    'html`🙂<x-' + tag + ' .count=${' + value + '}></x-' + tag + '>`;',
  ].join('\n');
}

async function fixture(t: TestContext, eagerness: 'lazy' | 'eager' = 'lazy') {
  const files = [
    {fileName: a, text: source('a', "'a'")},
    {fileName: b, text: source('a', '123')},
    {
      fileName: c,
      text: source('a', "'c'").replace('🙂', '<!-- @ts-ignore -->'),
    },
    {fileName: d, text: 'css`p { color:red }`; html`<div>${missing}</div>`;'},
    {fileName: e, text: source('b', "'e'")},
    {fileName: names[5], text: 'export {};'},
    {
      fileName: config,
      text: [
        'export class Config extends HTMLElement {',
        '  static properties = { label: {type: Number} };',
        '  label = "";',
        '}',
        'customElements.define("x-config", Config);',
      ].join('\n'),
    },
    {
      fileName: declaration,
      text: [
        ...['a', 'b', 'c', 'd', 'unused'].map(
          (tag) =>
            `export class Card${tag} extends HTMLElement { count = 0; } customElements.define("x-${tag}", Card${tag});`
        ),
        "html`<x-a .count=${'private'}></x-a>`;",
      ].join('\n'),
    },
    {
      fileName: dependency,
      text: 'export declare class Widget extends HTMLElement {count: number;}',
    },
  ];

  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness,
    currentDirectory: '/app',
    files,
    rootFiles: [...names, config],
    compilerOptions: {strict: true},
  });

  t.after(() => registry.dispose());
  return registry;
}

function observed(
  registry: LazyRegistrySession,
  visit: (context: RuleContext) => Promise<void> | void
) {
  return new TemplateAnalysisSessionImpl(registry, tags, [
    ...builtins,
    {
      id: 'test-visit',
      defaults: 'error',
      strict: 'error',
      create(context) {
        return {file: () => visit(context)};
      },
    },
  ]);
}

function output({
  fileName,
  documents,
  cssDocuments,
  diagnostics,
  issues,
}: TemplateAnalysisResult) {
  return {fileName, documents, cssDocuments, diagnostics, issues};
}

for (const mode of ['lazy', 'eager'] as const) {
  test(
    mode + ' selection is captured, deduplicated and published in input order',
    async (t) => {
      const registry = await fixture(t, mode);
      const session: TemplateAnalysisSession = createTemplateAnalysisSession(
        registry,
        tags
      );
      const extract = t.mock.method(registry, 'extractTaggedTemplates');
      assert.deepEqual(await session.analyzeFiles([]), []);
      assert.equal(registry.current(), undefined);
      const selected = [b, a, b, config];
      const pending = session.analyzeFiles(selected);
      selected.length = 0;
      const results: readonly TemplateAnalysisResult[] = await pending;
      assert.deepEqual(
        results.map((result) => result.fileName),
        [b, a, b, config]
      );
      assert.equal(results[0], results[2]);
      assert.ok(Object.isFrozen(results) && results.every(Object.isFrozen));
      assert.deepEqual(
        extract.mock.calls.map(({arguments: [file]}) => file),
        [b, a, config]
      );
      assert.equal(results[0].diagnostics.length, 0);
      assert.equal(
        results[1].diagnostics[0].source,
        'no-incompatible-type-binding'
      );
      assert.equal(results[3].documents.length, 0);
      assert.equal(
        results[3].diagnostics[0].source,
        'no-incompatible-property-type'
      );
      assert.deepEqual(await session.analyzeFiles([]), []);
      assert.equal(session.current(), results[3]);
      const [single] = await session.analyzeFiles([a]);
      assert.deepEqual(output(single), output(await session.analyzeFile(a)));
      const repeated = await session.analyzeFiles([b, a, b]);
      assert.equal(session.current(), repeated[0]);
    }
  );

  test(
    mode + ' rejects late non-members without partial scope or extraction',
    async (t) => {
      const registry = await fixture(t, mode);
      const session = createTemplateAnalysisSession(registry, tags);
      const extract = t.mock.method(registry, 'extractTaggedTemplates');
      for (const invalid of [dependency, '/app/missing.ts']) {
        await assert.rejects(
          session.analyzeFiles([a, invalid]),
          /dependency|project source/i
        );
        assert.equal(registry.current(), undefined);
        assert.equal(extract.mock.callCount(), 0);
      }

      const [first] = await session.analyzeFiles([a]);
      const view = registry.current();
      assert.ok(view?.byTagName('x-a'));
      await assert.rejects(
        session.analyzeFiles([b, dependency]),
        /dependency|project source/i
      );
      assert.equal(registry.current(), view);
      assert.equal(session.current(), first);
      assert.equal(extract.mock.callCount(), 1);
      const [imported] = await session.analyzeFiles([declaration]);
      assert.equal(
        imported.diagnostics[0].source,
        'no-incompatible-type-binding'
      );
    }
  );
}

test('disabled configuration checks leave declaration metadata lazy', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const enrich = t.mock.method(registry, 'enrich');
  const session = createTemplateAnalysisSession(registry, {
    ...tags,
    rules: {
      'no-incompatible-property-type': 'off',
      'no-invalid-attribute-name': 'off',
      'no-property-visibility-mismatch': 'off',
    },
  });

  const [declarations] = await session.analyzeFiles([config, names[5]]);
  assert.deepEqual(declarations.diagnostics, []);
  assert.equal(enrich.mock.callCount(), 0);
});

test('all groups contribute requirements before checking starts', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const enrich = t.mock.method(registry, 'enrich');
  const files = [a, b, c, d, e, config];
  const extract = registry.extractTaggedTemplates.bind(registry);
  let preparing = 0;
  let checking = 0;
  let peakPreparation = 0;
  let peakChecking = 0;
  const order: string[] = [];
  const completed = Promise.withResolvers<void>();
  t.mock.method(
    registry,
    'extractTaggedTemplates',
    async (...args: Parameters<typeof extract>) => {
      peakPreparation = Math.max(peakPreparation, ++preparing);
      const records = await extract(...args);
      preparing--;
      return records;
    }
  );

  const session = observed(registry, async ({fileName, view}) => {
    assert.equal(preparing, 0);
    assert.equal(enrich.mock.callCount(), 1);
    assert.equal(view, registry.current());
    for (const tag of ['a', 'b']) {
      assert.equal(
        capabilityStatus(
          view.byTagName('x-' + tag)!,
          AnalysisCapability.semantics
        ),
        'complete'
      );
    }

    assert.equal(
      capabilityStatus(
        view.byTagName('x-unused')!,
        AnalysisCapability.semantics
      ),
      'not-collected'
    );
    peakChecking = Math.max(peakChecking, ++checking);
    if (fileName === a) {
      await completed.promise;
    }

    await Promise.resolve();
    order.push(fileName);
    if (fileName === b) {
      completed.resolve();
    }

    checking--;
  });

  const results = await session.analyzeFiles(files);
  assert.equal(peakPreparation, 4);
  assert.equal(peakChecking, 4);
  assert.ok(order.indexOf(b) < order.indexOf(a));
  assert.deepEqual(order.toSorted(), files.toSorted());
  assert.deepEqual(
    results.map((result) => result.fileName),
    files
  );
  const view = registry.current()!;
  const requested = enrich.mock.calls[0].arguments[0];
  assert.deepEqual(
    requested.toSorted(),
    ['x-a', 'x-b', 'x-config']
      .map((tag) => view.byTagName(tag)!.declarationEvidence.id)
      .sort()
  );
  assert.ok(results.every((result) => result.generation === view.generation));
  assert.equal(results[2].diagnostics.length, 0);
  assert.equal(results[3].cssDocuments.length, 1);
  assert.equal(results[3].issues[0].code, 'binding-type-unavailable');
  const repeated = await session.analyzeFiles(files);
  assert.deepEqual(repeated.map(output), results.map(output));
  assert.equal(enrich.mock.callCount(), 1);

  const other = (await fixture(t)) as LazyRegistrySession;
  await other.collectScope(files);
  const control = createTemplateAnalysisSession(other, tags);
  for (const file of files) {
    await control.analyzeFile(file);
  }

  for (const result of results) {
    assert.deepEqual(
      output(result),
      output(await control.analyzeFile(result.fileName))
    );
  }

  await registry.update([{fileName: a, text: source('a', '123')}]);
  const edited = await createTemplateAnalysisSession(
    registry,
    tags
  ).analyzeFiles(files);
  assert.equal(edited[0].diagnostics.length, 0);
  assert.equal(results[0].diagnostics.length, 1);
  assert.notEqual(edited[0].snapshotId, results[0].snapshotId);
  assert.deepEqual(edited.slice(1).map(output), results.slice(1).map(output));
});

test('four consumers check four distinct lazy components once and own their edits', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  await registry.collectScope([a, b, c, d]);
  await registry.update(
    [a, b, c, d].map((fileName, i) => ({
      fileName,
      text: source('abcd'[i], "'v'"),
    }))
  );

  const visits: string[] = [];
  const session = observed(registry, ({fileName, view}) => {
    visits.push(fileName);
    for (const tag of ['a', 'b', 'c', 'd']) {
      assert.equal(
        capabilityStatus(
          view.byTagName('x-' + tag)!,
          AnalysisCapability.semantics
        ),
        'complete'
      );
    }
  });

  const results = await session.analyzeFiles([a, b, c, d]);
  assert.deepEqual(visits, [a, b, c, d]);
  assert.equal(session.current(), results[3]);
  const edit = {range: {start: 0, end: 2}, newText: 'text'};
  for (const [i, result] of results.entries()) {
    assert.equal(result.generation, registry.current()!.generation);
    const own = await session.projectEdits(result, result.documents[0], [edit]);
    assert.ok(own.ok);
    assert.equal(own.fileName, result.fileName);
    assert.deepEqual(
      await session.projectEdits(
        result,
        results[(i + 1) % results.length].documents[0],
        [edit]
      ),
      {ok: false, reason: 'foreign'}
    );
  }
});

test('already cancelled calls dispatch no work, including empty selections', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const session = createTemplateAnalysisSession(registry, tags);
  const scope = t.mock.method(registry, 'collectScope');
  const signal = AbortSignal.abort();
  for (const files of [[], [a, b]]) {
    await assert.rejects(session.analyzeFiles(files, {signal}), {
      name: 'AbortError',
    });
  }

  assert.equal(scope.mock.callCount(), 0);
  assert.equal(session.current(), undefined);
});

for (const stage of ['prepare', 'check']) {
  for (const cause of ['cancel', 'enrich', 'replace', 'fail']) {
    test(`${cause} during ${stage} leaves template history untouched and drains siblings`, async (t) => {
      const registry = (await fixture(t)) as LazyRegistrySession;
      const controller = new AbortController();
      const entered = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      const visited: string[] = [];
      let paused = false;
      async function block(file: string) {
        visited.push(file);
        if (!paused) {
          return;
        }

        if (file === b) {
          entered.resolve();
          await resume.promise;
        }

        if (cause === 'fail' && file === c) {
          throw new Error('injected sibling failure');
        }
      }

      const session = observed(registry, ({fileName}) =>
        stage === 'check' ? block(fileName) : undefined
      );
      const previous = await session.analyzeFile(names[5]);
      const publish = t.mock.method(
        TemplateDocumentsCache.prototype,
        'publish'
      );
      const extract = registry.extractTaggedTemplates.bind(registry);
      if (stage === 'prepare') {
        t.mock.method(
          registry,
          'extractTaggedTemplates',
          async (...args: Parameters<typeof extract>) => {
            const records = await extract(...args);
            await block(args[0]);
            return records;
          }
        );
      }

      paused = true;
      const pending = session.analyzeFiles(names, {signal: controller.signal});
      await entered.promise;
      const rejected = assert.rejects(
        pending,
        cause === 'cancel'
          ? /abort/i
          : cause === 'fail'
            ? /sibling failure/
            : /superseded/
      );
      try {
        if (cause === 'cancel') {
          controller.abort();
        } else if (cause === 'enrich') {
          await registry.enrich([
            registry.current()!.byTagName('x-unused')!.declarationEvidence.id,
          ]);
        } else if (cause === 'replace') {
          await registry.update([{fileName: a, text: source('a', '123')}]);
        }

        await new Promise<void>((resolve) => setImmediate(resolve));
        assert.equal(session.current(), previous);
        assert.equal(publish.mock.callCount(), 0);
      } finally {
        paused = false;
        resume.resolve();
      }

      await rejected;
      assert.ok(visited.includes(a));
      assert.equal(visited.includes(e), false);
      assert.equal(session.current(), previous);
      assert.equal(publish.mock.callCount(), 0);
      const [retried] = await session.analyzeFiles(names);
      assert.equal(retried.diagnostics.length, cause === 'replace' ? 0 : 1);
      assert.equal(publish.mock.callCount(), 1);
    });
  }
}

test('a concurrent same-snapshot mutation during enrichment cannot be adopted', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const session = createTemplateAnalysisSession(registry, tags);
  const enrich = registry.enrich.bind(registry);
  t.mock.method(
    registry,
    'enrich',
    async (...args: Parameters<typeof enrich>) => {
      await enrich([
        registry.current()!.byTagName('x-unused')!.declarationEvidence.id,
      ]);
      return enrich(...args);
    },
    {times: 1}
  );

  await assert.rejects(session.analyzeFiles([a, b]), /superseded/);
  assert.equal(session.current(), undefined);
  assert.equal((await session.analyzeFiles([a, b])).length, 2);
});

test('disposal waits for outstanding file work even after another rule has failed', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const ready = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const session = observed(registry, async ({fileName, checks}) => {
    if (fileName === b) {
      await checks.source();
      ready.resolve();
      await resume.promise;
    } else {
      throw new Error('failed rule');
    }
  });

  const rejected = assert.rejects(
    session.analyzeFiles([a, b]),
    /failed rule|superseded|disposed/
  );
  await ready.promise;
  let disposed = false;
  const closing = registry.dispose().then(() => {
    disposed = true;
  });
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(disposed, false);
  } finally {
    resume.resolve();
  }

  await Promise.all([closing, rejected]);
  assert.equal(session.current(), undefined);
});

test('alternating position queries retain bounded current analyses without moving publication', async (t) => {
  const files = Array.from({length: 18}, (_, index) => ({
    fileName: '/app/test' + index + '.ts',
    text: 'html`<input .value=${1}>`;',
  }));
  const names = files.map((file) => file.fileName);
  const registry = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/app',
    files,
    rootFiles: names,
  });
  t.after(() => registry.dispose());
  const session = createTemplateAnalysisSession(registry, tags);
  const extract = t.mock.method(registry, 'extractTaggedTemplates');
  const results = await session.analyzeFiles([...names, names[0]]);
  extract.mock.resetCalls();
  for (const name of [names[0], names[17], names[0], names[17]]) {
    await session.hoverProperty(name, 14);
    await session.completeProperties(name, 14);
    await session.definitionProperty(name, 14);
  }
  assert.equal(extract.mock.callCount(), 0);
  assert.equal(session.current(), results.at(-1));
  const evicted = results[1];
  assert.ok((await session.projectEdits(evicted, evicted.documents[0], [])).ok);
  await session.hoverProperty(names[1], 14);
  assert.equal(extract.mock.callCount(), 1);
  await registry.dispose();
  assert.equal(session.current(), undefined);
});
