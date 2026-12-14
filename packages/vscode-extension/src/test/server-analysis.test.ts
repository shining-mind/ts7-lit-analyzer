import assert from 'node:assert/strict';
import {workspace, languages} from 'vscode';
import {LitProviders} from '../host/providers.js';
import {
  createRegistryView,
  type TemplateAnalysisResult,
} from '@ts7-lit-analyzer/analyzer-core';
import type {ServerProject} from '@ts7-lit-analyzer/analyzer-core/server';
import {ProjectRuntime} from '../host/project-runtime.js';
import {RunAcceptance, type AnalysisRun} from '../host/run-acceptance.js';
import {
  analyzeScope,
  ServerAnalysis,
  synchronizedProject,
} from '../host/server-analysis.js';

const project = {id: 'app', currentDirectory: '/app'};
const app = '/app/app.ts';
const lib = '/lib/count.ts';

function view(generation = 1) {
  return createRegistryView({
    project,
    snapshotId: 'snapshot',
    generation,
    components: [],
    issues: [],
    containsOverlays: false,
    overlayFiles: [],
  });
}

function candidate(
  sources = new Map<string, string>()
): ServerProject & {disposed: number} {
  const snapshot = view();
  return {
    disposed: 0,
    current: () => snapshot,
    async sourceText(file) {
      return sources.get(file);
    },
    async dispose() {
      this.disposed++;
    },
    templates: {
      async projectEdits() {
        throw new Error('Unexpected edit projection');
      },
      async analyzeFile(fileName) {
        return {
          fileName,
          projectId: project.id,
          snapshotId: snapshot.snapshotId,
          generation: snapshot.generation,
          diagnostics: [],
          issues: [],
          documents: [],
          cssDocuments: [],
        };
      },
      async hoverProperty() {
        return undefined;
      },
      async definitionProperty() {
        return undefined;
      },
      async completeProperties() {
        return [];
      },
      current: () => undefined,
    },
  };
}

function fixture() {
  const doc = {
    fileName: app,
    uri: 'file:///app/app.ts',
    version: 1,
    isDirty: false,
    text: 'first',
    lifetime: Symbol(),
  };
  const documents = [doc];
  const errors: string[] = [];
  const logger = {
    normal() {},
    verbose() {},
    debug() {},
    error(event: string) {
      errors.push(event);
    },
  };
  const acceptance = new RunAcceptance({
    tracker: {documents: () => documents},
    isDisposed: () => false,
    owns: () => true,
    logger,
  });
  const runtime = new ProjectRuntime({
    key: 'app',
    kind: 'configured',
    project,
    currentDirectory: '/app',
  });
  runtime.openFiles.add(doc.uri);
  const run: AnalysisRun = {
    runtime,
    revision: 0,
    controller: new AbortController(),
    versions: acceptance.captureVersions(),
    startedAt: undefined,
  };
  const session = candidate(new Map([[app, doc.text]]));
  const published: (readonly TemplateAnalysisResult[])[] = [];
  let active = true;
  let replacement: () => Promise<typeof session> = async () => session;
  const cleared: string[] = [];
  const analysis = new ServerAnalysis(
    {
      current: () => active,
      disconnected: () => {
        active = false;
      },
      connection: {
        disconnected: new AbortController().signal,
        async defaultProject() {
          return project;
        },
        async openProject(_association, _files, _signal, options) {
          assert.equal(options?.collectTiming, false);
          return replacement();
        },
        async dispose() {},
      },
      output: {
        clear(uris) {
          cleared.push(...uris);
        },
        publish(results) {
          published.push(results);
        },
      },
    },
    acceptance,
    logger
  );
  return {
    analysis,
    acceptance,
    run,
    doc,
    documents,
    errors,
    session,
    published,
    cleared,
    connected: () => active,
    replace(next: typeof replacement) {
      replacement = next;
    },
    disconnect() {
      active = false;
    },
  };
}

suite('Canonical server analysis', () => {
  test('reports incomplete coverage in Output without inventing a diagnostic range', async () => {
    const doc = await workspace.openTextDocument({
      language: 'typescript',
      content: 'const value = 1;',
    });
    const uri = doc.uri.toString(true);
    const events: unknown[] = [];
    const output = new LitProviders(() => undefined, {
      normal(event, fields) {
        events.push([event, fields]);
      },
      error() {},
      debug() {},
      verbose() {},
    });
    try {
      const result = await candidate().templates.analyzeFile(doc.fileName);
      output.publish(
        [
          {
            ...result,
            issues: [{code: 'unsupported', message: 'Uncertain markup'}],
          },
        ],
        new Map([
          [
            uri,
            {
              uri,
              fileName: doc.fileName,
              version: doc.version,
              text: doc.getText(),
              isDirty: doc.isDirty,
            },
          ],
        ])
      );
      assert.deepEqual(events, [
        [
          'analysis.incomplete',
          {file: doc.fileName, code: 'unsupported', range: undefined},
        ],
      ]);
      assert.ok(
        !languages
          .getDiagnostics(doc.uri)
          .some((item) => item.source === 'ts7-lit-analyzer')
      );
    } finally {
      output.dispose();
    }
  });

  test('waits for the component even when the consumer matches, releasing each stale candidate', async () => {
    const expected = new Map([
      [app, 'consumer'],
      [lib, 'string'],
    ]);
    const old = candidate(
      new Map([
        [app, 'consumer'],
        [lib, 'number'],
      ])
    );
    const fresh = candidate(expected);
    let count = 0;
    const result = await synchronizedProject(
      async () => (count++ ? fresh : old),
      expected,
      new Set([app]),
      new AbortController().signal
    );
    assert.equal(result, fresh);
    assert.equal(old.disposed, 1);
    assert.equal(fresh.disposed, 0);
    await result.dispose();
  });

  test('requires contributing sources across projects while allowing unrelated tabs', async () => {
    const expected = new Map([
      [app, 'consumer'],
      [lib, 'value'],
      ['/other/unrelated.ts', 'other project'],
    ]);
    const old = candidate(new Map([[app, 'consumer']]));
    const contributing = view();
    old.current = () => ({
      ...contributing,
      components: () => [
        {
          project,
          declaration: {kind: 'class', name: 'Counter', customElement: true},
          declarationEvidence: {
            id: 'counter',
            fileName: lib,
            range: {start: 0, end: 1},
          },
          members: [],
          registrations: [],
          analysis: {complete: 0, incomplete: 0, issues: []},
        },
      ],
    });
    const fresh = candidate(
      new Map([
        [app, 'consumer'],
        [lib, 'value'],
      ])
    );
    let attempts = 0;
    const result = await synchronizedProject(
      async () => (attempts++ ? fresh : old),
      expected,
      new Set([app]),
      new AbortController().signal
    );
    assert.equal(result, fresh);
    assert.equal(old.disposed, 1);
    await result.dispose();
  });

  test('bounds retries for missing required sources and cancels an outstanding read', async () => {
    const expected = new Map([[app, 'consumer']]);
    const attempts: ReturnType<typeof candidate>[] = [];
    const controller = new AbortController();
    await assert.rejects(
      synchronizedProject(
        async () => {
          const session = candidate();
          attempts.push(session);
          return session;
        },
        expected,
        new Set([app]),
        controller.signal
      ),
      /synchronized/
    );
    assert.equal(attempts.length, 5);
    assert.ok(attempts.every((item) => item.disposed === 1));
    const last = candidate();
    last.sourceText = async () => {
      controller.abort();
      return 'consumer';
    };
    await assert.rejects(
      synchronizedProject(
        async () => last,
        expected,
        new Set([app]),
        controller.signal
      ),
      {name: 'AbortError'}
    );
    assert.equal(last.disposed, 1);
  });

  test('a removed, reopened, clean or text-changed document invalidates late work', () => {
    const {acceptance, run, documents, doc, errors} = fixture();
    assert.ok(acceptance.isCurrent(run));
    documents.pop();
    assert.equal(acceptance.isCurrent(run), false);
    documents.push({...doc, lifetime: Symbol()});
    assert.equal(acceptance.isCurrent(run), false);
    documents[0] = {...doc, version: 2};
    assert.equal(acceptance.isCurrent(run), false);
    documents[0] = {...doc, text: 'replacement'};
    acceptance.handleFailure(run, new Error('obsolete failure'));
    assert.deepEqual(errors, []);
  });

  test('reruns earlier consumers after enrichment instead of changing their generation labels', async () => {
    const session = candidate();
    const analyze = session.templates.analyzeFile;
    let current = view();
    session.current = () => current;
    const calls: string[] = [];
    session.templates.analyzeFile = async (file) => {
      calls.push(file);
      if (file === lib) current = view(2);
      return {...(await analyze(file)), generation: current.generation};
    };
    const {results} = await analyzeScope(
      session,
      [app, lib],
      new AbortController().signal
    );
    assert.deepEqual(calls, [app, lib, app]);
    assert.deepEqual(
      results.map((r) => r.generation),
      [2, 2]
    );
  });

  test('a delayed analyzer failure retains only the stale status view', async () => {
    const {
      analysis,
      run,
      errors,
      acceptance,
      session,
      replace,
      connected,
      published,
      cleared,
      doc,
    } = fixture();
    const {runtime} = run;
    await analysis.execute(run);
    const accepted = runtime.view;
    assert.ok(accepted);
    analysis.invalidate(runtime);
    const next = {
      ...run,
      revision: ++runtime.revision,
      controller: new AbortController(),
    };
    const pending = Promise.withResolvers<TemplateAnalysisResult>();
    const started = Promise.withResolvers<void>();
    const replacement = candidate(new Map([[app, doc.text]]));
    replacement.templates.analyzeFile = async () => {
      started.resolve();
      return pending.promise;
    };
    replace(async () => replacement);
    const result = analysis
      .execute(next)
      .catch((error) => acceptance.handleFailure(next, error));
    await started.promise;
    assert.equal(session.disposed, 1);
    assert.equal(runtime.view, accepted);
    pending.reject(new Error('analysis failed'));
    await result;
    assert.ok(connected());
    assert.equal(runtime.error, 'analysis failed');
    assert.deepEqual(errors, ['analysis.failed']);
    assert.equal(runtime.view, accepted);
    assert.equal(runtime.serverProject, undefined);
    assert.equal(runtime.acceptedRun, undefined);
    assert.ok(runtime.stale);
    assert.equal(replacement.disposed, 1);
    assert.equal(published.length, 1);
    assert.deepEqual(cleared, [doc.uri]);
    assert.equal(
      await analysis.feature(
        runtime,
        next.controller.signal,
        async () => 'stale'
      ),
      undefined
    );
    await runtime.release();
    assert.equal(runtime.view, undefined);
  });

  for (const stage of ['open', 'read', 'analysis', 'feature']) {
    test(
      'reports a pipe failure during ' + stage + ' to the active owner',
      async () => {
        const {analysis, run, session, connected, replace} = fixture();
        const fail = async (): Promise<never> => {
          throw Object.assign(new Error('broken pipe'), {code: 'EPIPE'});
        };
        if (stage === 'open') replace(fail);
        if (stage === 'read') session.sourceText = fail;
        if (stage === 'analysis') session.templates.analyzeFile = fail;
        if (stage === 'feature') {
          await analysis.execute(run);
          await assert.rejects(
            analysis.feature(run.runtime, run.controller.signal, fail),
            /broken pipe/
          );
          await run.runtime.release();
        } else {
          await assert.rejects(analysis.execute(run), /broken pipe/);
        }
        assert.equal(connected(), false);
      }
    );
  }

  test('an obsolete empty result cannot clear diagnostics or retain its project', async () => {
    const {analysis, session, run, published, disconnect} = fixture();
    const analyze = session.templates.analyzeFile;
    session.templates.analyzeFile = async (file) => {
      disconnect();
      return analyze(file);
    };
    await analysis.execute(run);
    assert.deepEqual(published, []);
    assert.equal(session.disposed, 1);
    assert.ok(run.runtime.stale);
  });

  test('rejects cancelled and late features after an asynchronous target lookup', async () => {
    const {analysis, run, published, disconnect} = fixture();
    await analysis.execute(run);
    assert.equal(published.length, 1);
    const token = new AbortController();
    assert.equal(
      await analysis.feature(run.runtime, token.signal, async () => {
        token.abort();
        return 'cancelled';
      }),
      undefined
    );
    assert.equal(
      await analysis.feature(
        run.runtime,
        new AbortController().signal,
        async () => {
          disconnect();
          return 'obsolete';
        }
      ),
      undefined
    );
    assert.equal(published.length, 1);
  });
});
