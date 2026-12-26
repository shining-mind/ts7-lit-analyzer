import assert from 'node:assert/strict';
import {vi, test, type TestContext} from 'vitest';
import {
  AnalysisCapability,
  capabilityStatus,
  createRegistrySession,
  createTemplateAnalysisSession,
  type LazyRegistrySession,
  type TemplateAnalysisSession,
  type TemplateAnalysisResult,
} from '@ts7-lit-analyzer/analyzer-core';
import {
  withAnalyzerWork,
  type AnalyzerWork,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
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

  t.onTestFinished(() => registry.dispose());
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
      const extract = vi.spyOn(registry, 'extractTaggedTemplates');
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
        extract.mock.calls.map(([file]) => file),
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
      const extract = vi.spyOn(registry, 'extractTaggedTemplates');
      for (const invalid of [dependency, '/app/missing.ts']) {
        await assert.rejects(
          session.analyzeFiles([a, invalid]),
          /dependency|project source/i
        );
        assert.equal(registry.current(), undefined);
        assert.equal(extract.mock.calls.length, 0);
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
      assert.equal(extract.mock.calls.length, 1);
      const [imported] = await session.analyzeFiles([declaration]);
      assert.equal(
        imported.diagnostics[0].source,
        'no-incompatible-type-binding'
      );
    }
  );
}

test('listeners and apparent decorator text leave the enclosing class lazy', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const session = createTemplateAnalysisSession(registry, tags);
  const initial = [
    "import './cards.js';",
    'export class Config extends HTMLElement {',
    '  label = "";',
    '  render() { return html`<x-a .count=${1} @hide=${this.close}></x-a>`; }',
    '  close(): void {}',
    '}',
    'customElements.define("x-config", Config);',
  ].join('\n');
  await registry.collectScope([config]);
  const check = async (text: string, requested: boolean) => {
    await registry.update([{fileName: config, text}]);
    const result = await session.analyzeFile(config);
    assert.deepEqual(
      result.diagnostics.map(({source}) => source),
      requested ? ['no-invalid-attribute-name'] : []
    );
    const view = registry.current()!;
    const collected = (tag: string) =>
      capabilityStatus(view.byTagName(tag)!, AnalysisCapability.semantics) !==
      'not-collected';
    assert.ok(collected('x-a'));
    assert.equal(collected('x-config'), requested);
  };
  await check(initial, false);
  await check(
    initial.replace('export class', '@register() export class'),
    false
  );
  await check(initial + '\n__decorate([register("x-config")], Config);', false);
  await check(
    initial.replace('label = "";', 'label = "properties"; // __decorate'),
    false
  );
  await check(
    initial.replace(
      'label = "";',
      'static properties = { label: {attribute: "bad name"} }; label = "";'
    ),
    true
  );
  await check(initial, false);
});

test('disabled configuration checks leave declaration metadata lazy', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const enrich = vi.spyOn(registry, 'enrich');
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
  assert.equal(enrich.mock.calls.length, 0);
});

test('all groups contribute requirements before checking starts', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const enrich = vi.spyOn(registry, 'enrich');
  const files = [a, b, c, d, e, config];
  const extract = registry.extractTaggedTemplates.bind(registry);
  let preparing = 0;
  let checking = 0;
  let peakPreparation = 0;
  let peakChecking = 0;
  const order: string[] = [];
  const completed = Promise.withResolvers<void>();
  vi.spyOn(registry, 'extractTaggedTemplates').mockImplementation(
    async (...args: Parameters<typeof extract>) => {
      peakPreparation = Math.max(peakPreparation, ++preparing);
      const records = await extract(...args);
      preparing--;
      return records;
    }
  );

  const session = observed(registry, async ({fileName, view}) => {
    assert.equal(preparing, 0);
    assert.equal(enrich.mock.calls.length, 1);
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
  const requested = enrich.mock.calls[0][0];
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
  assert.equal(enrich.mock.calls.length, 1);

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
  const scope = vi.spyOn(registry, 'collectScope');
  const signal = AbortSignal.abort();
  for (const files of [[], [a, b]]) {
    await assert.rejects(session.analyzeFiles(files, {signal}), {
      name: 'AbortError',
    });
  }

  assert.equal(scope.mock.calls.length, 0);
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
      const publish = vi.spyOn(TemplateDocumentsCache.prototype, 'publish');
      const extract = registry.extractTaggedTemplates.bind(registry);
      if (stage === 'prepare') {
        vi.spyOn(registry, 'extractTaggedTemplates').mockImplementation(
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
        assert.equal(publish.mock.calls.length, 0);
      } finally {
        paused = false;
        resume.resolve();
      }

      await rejected;
      assert.ok(visited.includes(a));
      assert.equal(visited.includes(e), false);
      assert.equal(session.current(), previous);
      assert.equal(publish.mock.calls.length, 0);
      const [retried] = await session.analyzeFiles(names);
      assert.equal(retried.diagnostics.length, cause === 'replace' ? 0 : 1);
      assert.equal(publish.mock.calls.length, 1);
    });
  }
}

test('prepared names can join before and during rules without publishing the batch', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const session = observed(registry, async ({fileName}) => {
    if (fileName !== a) return;
    entered.resolve();
    await resume.promise;
  });
  const control = createTemplateAnalysisSession(registry, tags);
  await control.analyzeFiles([a, b]);
  const offset = source('a', "'a'").indexOf('.count') + 3;
  const expected = await control.complete(a, offset);
  assert.ok(
    expected.some(
      (item) => item.label === 'count' && item.typeText === 'number'
    )
  );
  const previous = await session.analyzeFile(b);
  let prepared: ReturnType<typeof registry.current>;
  const enrich = vi.spyOn(registry, 'enrich');
  const publish = vi.spyOn(TemplateDocumentsCache.prototype, 'publish');
  const controller = new AbortController();
  const first = Promise.withResolvers<typeof expected>();
  const late = Promise.withResolvers<typeof expected>();
  let accepts:
    | Parameters<NonNullable<Parameters<typeof session.analyzeFiles>[2]>>[0]
    | undefined;
  let closed = false;
  const ignored: unknown[] = [];
  const request = {fileName: a, offset, signal: new AbortController().signal};
  const batchWork: AnalyzerWork = {counts: {}, paths: [], decisions: []};
  const queryWork: AnalyzerWork = {counts: {}, paths: [], decisions: []};
  const pending = withAnalyzerWork(batchWork, () =>
    session.analyzeFiles([a], {signal: controller.signal}, (accept) => {
      prepared = registry.current();
      accepts = accept;
      accept({...request, deliver: first.resolve});
      accept({
        ...request,
        signal: AbortSignal.abort(),
        deliver: (items) => ignored.push(items),
      });
      // Positions in expressions cannot use the name shortcut.
      accept({
        ...request,
        offset: offset + 7,
        deliver: (items) => ignored.push(items),
      });
      return () => {
        closed = true;
      };
    })
  );
  const rejected = assert.rejects(pending, /abort/i);
  try {
    await entered.promise;
    assert.ok(accepts);
    assert.equal(batchWork.counts.preparedNames, 1);
    withAnalyzerWork(queryWork, () =>
      accepts!({...request, deliver: late.resolve})
    );
    for (const result of await Promise.all([first.promise, late.promise])) {
      assert.deepEqual(result, expected);
      assert.ok(Object.isFrozen(result));
    }
    assert.equal(batchWork.counts.preparedNames, 2);
    assert.equal(queryWork.counts.preparedNames, 0);
    assert.equal(session.current(), previous);
    assert.equal(registry.current(), prepared);
    assert.equal(enrich.mock.calls.length, 0);
    assert.equal(publish.mock.calls.length, 0);
    controller.abort();
    accepts({...request, deliver: (items) => ignored.push(items)});
  } finally {
    controller.abort();
    resume.resolve();
    await rejected;
  }
  assert.ok(closed);
  assert.deepEqual(ignored, []);
  assert.equal(session.current(), previous);
  assert.equal(publish.mock.calls.length, 0);
  assert.deepEqual(await session.complete(a, offset), expected);
  assert.equal(publish.mock.calls.length, 1);
});

test('prepared event names use the session HTML vocabulary before rules finish', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const text = 'html`<x-a @></x-a>`;';
  await registry.update([{fileName: a, text}]);
  const options = {
    ...tags,
    htmlData: [{tag: 'x-a', events: ['custom']}],
  };
  const control = createTemplateAnalysisSession(registry, options);
  await control.analyzeFile(a);
  const offset = text.indexOf('@') + 1;
  const expected = await control.complete(a, offset);
  assert.ok(expected.some((item) => item.label === 'custom'));

  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const session = new TemplateAnalysisSessionImpl(registry, options, [
    ...builtins,
    {
      id: 'test-visit',
      defaults: 'error',
      strict: 'error',
      create() {
        return {
          async file() {
            entered.resolve();
            await resume.promise;
          },
        };
      },
    },
  ]);
  const delivered = Promise.withResolvers<typeof expected>();
  const pending = session.analyzeFiles([a], undefined, (accept) => {
    accept({
      fileName: a,
      offset,
      signal: new AbortController().signal,
      deliver: delivered.resolve,
    });
    return () => {};
  });

  await entered.promise;
  assert.deepEqual(await delivered.promise, expected);
  resume.resolve();
  await pending;
});

for (const failure of ['subscribe', 'unsubscribe']) {
  test(
    'a failed ' + failure + ' drains prepared name reads without publishing',
    async (t) => {
      const registry = (await fixture(t)) as LazyRegistrySession;
      let duringRules: (() => void) | undefined;
      const session = observed(registry, () => duringRules?.());
      const previous = await session.analyzeFile(a);
      const offset = source('a', "'a'").indexOf('.count') + 3;
      const started = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      const failed = Promise.withResolvers<void>();
      const memberType = registry.memberType.bind(registry);
      let hold = false;
      vi.spyOn(registry, 'memberType').mockImplementation(
        async (...args: Parameters<typeof memberType>) => {
          if (hold) {
            hold = false;
            started.resolve();
            await resume.promise;
          }
          return memberType(...args);
        }
      );
      let delivered = false;
      let done = false;
      const publish = vi.spyOn(TemplateDocumentsCache.prototype, 'publish');
      const pending = session.analyzeFiles([a], undefined, (accept) => {
        const request = () => {
          hold = true;
          accept({
            fileName: a,
            signal: new AbortController().signal,
            offset,
            deliver: () => {
              delivered = true;
            },
          });
        };
        if (failure === 'subscribe') {
          request();
          failed.resolve();
          throw new Error(failure);
        }
        duringRules = request;
        return () => {
          failed.resolve();
          throw new Error(failure);
        };
      });
      const checked = assert
        .rejects(pending, new RegExp(failure))
        .finally(() => {
          done = true;
        });
      try {
        await Promise.race([
          Promise.all([started.promise, failed.promise]),
          checked,
        ]);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(done, false);
      } finally {
        resume.resolve();
        await checked;
      }
      assert.ok(!delivered);
      assert.equal(publish.mock.calls.length, 0);
      assert.equal(session.current(), previous);
    }
  );
}

test('a name requiring enrichment stays on the regular query path', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const session = new TemplateAnalysisSessionImpl(registry, tags);
  let attached = false;
  const [result] = await session.analyzeFiles([a], undefined, () => {
    attached = true;
    return () => {};
  });
  assert.equal(attached, false);
  assert.equal(session.current(), result);
  const items = await session.complete(
    a,
    source('a', "'a'").indexOf('.count') + 2
  );
  assert.ok(items.some((item) => item.label === 'count'));
});

test('a concurrent same-snapshot mutation during enrichment cannot be adopted', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const session = createTemplateAnalysisSession(registry, tags);
  const enrich = registry.enrich.bind(registry);
  vi.spyOn(registry, 'enrich').mockImplementationOnce(
    async (...args: Parameters<typeof enrich>) => {
      await enrich([
        registry.current()!.byTagName('x-unused')!.declarationEvidence.id,
      ]);
      return enrich(...args);
    }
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
  t.onTestFinished(() => registry.dispose());
  const session = createTemplateAnalysisSession(registry, tags);
  const extract = vi.spyOn(registry, 'extractTaggedTemplates');
  const results = await session.analyzeFiles([...names, names[0]]);
  extract.mockClear();
  for (const name of [names[0], names[17], names[0], names[17]]) {
    await session.hoverProperty(name, 14);
    await session.completeProperties(name, 14);
    await session.definitionProperty(name, 14);
  }
  assert.equal(extract.mock.calls.length, 0);
  assert.equal(session.current(), results.at(-1));
  const evicted = results[1];
  assert.ok((await session.projectEdits(evicted, evicted.documents[0], [])).ok);
  await session.hoverProperty(names[1], 14);
  assert.equal(extract.mock.calls.length, 1);
  await registry.dispose();
  assert.equal(session.current(), undefined);
});

test('a newly demanded receiver expands the batch before rules and checks each consumer once', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  const checked: {file: string; generation: number}[] = [];
  const session = observed(registry, ({fileName, view}) => {
    checked.push({file: fileName, generation: view.generation});
  });
  await registry.collectScope([a, b, e]);
  await session.analyzeFiles([a, b]);
  checked.length = 0;
  const enrich = vi.spyOn(registry, 'enrich');
  const results = await session.analyzeFiles([e], undefined, undefined, [
    a,
    e,
    b,
  ]);
  assert.equal(enrich.mock.calls.length, 1);
  assert.deepEqual(
    results.map((result) => result.fileName),
    [a, e, b]
  );
  const generation = registry.current()!.generation;
  assert.deepEqual(
    checked.toSorted((a, b) => a.file.localeCompare(b.file)),
    [a, b, e].map((file) => ({file, generation}))
  );
  checked.length = 0;
  const next = await session.analyzeFiles([e], undefined, undefined, [a, e, b]);
  assert.equal(enrich.mock.calls.length, 1);
  assert.deepEqual(
    next.map((result) => result.fileName),
    [e]
  );
  assert.deepEqual(checked, [
    {file: e, generation: registry.current()!.generation},
  ]);
});

test('prepared bindings on a verified receiver drain before unrelated enrichment', async (t) => {
  const registry = (await fixture(t)) as LazyRegistrySession;
  await registry.collectScope([a, e]);
  const control = createTemplateAnalysisSession(registry, tags);
  await control.analyzeFile(a);
  const position = source('a', "'a'").indexOf('.count') + 3;
  const expected = await control.complete(a, position);
  assert.ok(
    expected.some(
      (item) => item.label === 'count' && item.typeText === 'number'
    )
  );
  const session = observed(registry, () => {});
  let base: ReturnType<typeof registry.current>;
  const events: string[] = [];
  let returned: typeof expected | undefined;
  let generation: ReturnType<typeof registry.current>;
  let during: ReturnType<typeof session.current>;
  const old = registry.enrich.bind(registry);
  vi.spyOn(registry, 'enrich').mockImplementation(
    (...args: Parameters<typeof old>) => {
      events.push('enrichment');
      return old(...args);
    }
  );
  const result = await session.analyzeFiles([a, e], {}, (accept) => {
    base = registry.current();
    const signal = new AbortController().signal;
    accept({
      fileName: a,
      offset: position,
      signal,
      deliver: (items) => {
        returned = items;
        during = session.current();
        generation = registry.current();
        events.push('binding');
      },
    });
    for (const [fileName, offset] of [
      [e, position],
      [a, position - 4],
      [a, position + 7],
    ] as const) {
      accept({
        fileName,
        offset,
        signal,
        deliver: () => events.push('unexpected'),
      });
    }
    return () => events.push('closed');
  });
  assert.deepEqual(events, ['binding', 'closed', 'enrichment']);
  assert.deepEqual(returned, expected);
  assert.equal(during, undefined);
  assert.equal(generation, base);
  assert.notEqual(registry.current(), base);
  assert.equal(result.length, 2);
  assert.deepEqual(await session.complete(a, position), expected);
  assert.ok(
    (await session.complete(e, position)).some((item) => item.label === 'count')
  );
});
