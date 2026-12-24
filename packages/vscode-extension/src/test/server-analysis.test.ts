import {afterEach, beforeEach, suite, test} from 'vitest';
import assert from 'node:assert/strict';
import {workspace, languages, WorkspaceEdit, Uri, Range} from 'vscode';
import {
  mkdir,
  mkdtemp,
  writeFile,
  rm,
  symlink,
  realpath,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {observedPaths, sourceName} from '../host/project-inputs.js';
import {ProjectWatches} from '../host/project-watches.js';
import {LitProviders} from '../host/providers.js';
import type {TemplateAnalysisResult} from '@ts7-lit-analyzer/analyzer-core';
import {
  ServerSynchronizationError,
  type ServerProject,
  type AnalyzerWork,
} from '@ts7-lit-analyzer/analyzer-core/server';
import {
  project,
  candidate,
  view,
  unexpectedStylesheets,
} from './server-project.js';
import {ProjectRuntime} from '../host/project-runtime.js';
import {RunAcceptance, type AnalysisRun} from '../host/run-acceptance.js';
import {
  analyzeScope,
  type Publication,
  ServerAnalysis,
  synchronizedProject,
} from '../host/server-analysis.js';

const app = '/app/app.ts';
const lib = '/lib/count.ts';

function fixture(output?: Publication) {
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
  const events: string[] = [];
  const logger = {
    normal(event: string) {
      events.push(event);
    },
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
  const refreshes: ServerProject[] = [];
  let replacement: () => Promise<typeof session> = async () => session;
  const cleared: string[] = [];
  const analysis = new ServerAnalysis(
    {
      current: () => active,
      disconnected: () => {
        active = false;
      },
      connection: {
        ...unexpectedStylesheets,
        disconnected: new AbortController().signal,
        async defaultProject() {
          return project;
        },
        async openProject(_association, _files, _signal, options) {
          assert.equal(options?.collectTiming, false);
          return replacement();
        },
        async refreshProject(resident, files, _signal, options) {
          refreshes.push(resident);
          assert.deepEqual(
            files,
            documents
              .filter((doc) => runtime.openFiles.has(doc.uri))
              .map((doc) => doc.fileName)
          );
          assert.deepEqual(
            options?.expected,
            new Map(documents.map((doc) => [doc.fileName, doc.text]))
          );
          assert.ok(options?.isCurrent?.());
          const next = await replacement();
          resident.current = next.current;
          resident.templates.analyzeFile = next.templates.analyzeFile;
        },
        async dispose() {},
      },
      output: output ?? {
        clear(uris) {
          cleared.push(...uris);
        },
        publish(results) {
          published.push(results);
          return {status: 'accepted'};
        },
      },
    },
    acceptance,
    logger
  );
  return {
    analysis,
    refreshes,
    acceptance,
    run,
    doc,
    documents,
    errors,
    events,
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
  test('a virtual document with the same path cannot replace a captured file', async () => {
    const dir = await realpath(
      await mkdtemp(join(tmpdir(), 'lit-publication-'))
    );
    const history = workspace.registerTextDocumentContentProvider(
      'lit-history',
      {
        provideTextDocumentContent: () => 'const value = 0;',
      }
    );
    const output = new LitProviders(() => undefined);
    try {
      const file = join(dir, 'view.ts');
      await writeFile(file, 'const value = 1;');
      const current = await workspace.openTextDocument(file);
      const uri = current.uri.toString(true);
      const captured = {
        uri,
        fileName: current.fileName,
        version: current.version,
        text: current.getText(),
        isDirty: current.isDirty,
      };
      const copy = await workspace.openTextDocument(
        current.uri.with({scheme: 'lit-history', query: 'revision=old'})
      );
      assert.equal(copy.fileName, current.fileName);
      assert.notEqual(copy.uri.toString(true), uri);
      const result = {
        ...(await candidate().templates.analyzeFile(current.fileName)),
        diagnostics: [
          {
            fileName: current.fileName,
            range: {start: 6, end: 11},
            message: 'Current value',
            severity: 'warning' as const,
            source: 'test',
          },
        ],
      };
      const versions = [captured];
      assert.equal(output.publish([result], versions).status, 'accepted');
      assert.ok(
        languages
          .getDiagnostics(current.uri)
          .some((item) => item.message === 'Current value')
      );
      assert.ok(
        !languages
          .getDiagnostics(copy.uri)
          .some((item) => item.message === 'Current value')
      );
      captured.version++;
      assert.deepEqual(output.publish([result], versions), {
        status: 'rejected',
        reason: 'versionMismatch',
        fileName: current.fileName,
        uri,
        expectedVersion: captured.version,
        currentVersion: current.version,
      });
      const missing = current.uri.with({query: 'other'}).toString(true);
      const absent = [{...captured, uri: missing, version: current.version}];
      assert.deepEqual(output.publish([result], absent), {
        status: 'rejected',
        reason: 'missingDocument',
        fileName: current.fileName,
        uri: missing,
        expectedVersion: current.version,
      });
    } finally {
      output.dispose();
      history.dispose();
      await rm(dir, {recursive: true, force: true});
    }
  });

  test('only full publication advances coverage while valid findings survive local display errors', async () => {
    const first = await workspace.openTextDocument({
      language: 'typescript',
      content: 'const a = 1;',
    });
    const second = await workspace.openTextDocument({
      language: 'typescript',
      content: 'const b = 2;',
    });
    const output = new LitProviders(() => undefined);
    const {analysis, run, documents, replace, acceptance, events} =
      fixture(output);
    const {runtime} = run;
    documents.length = 0;
    runtime.openFiles.clear();
    for (const doc of [first, second]) {
      const uri = doc.uri.toString(true);
      documents.push({
        uri,
        version: doc.version,
        fileName: doc.fileName,
        text: doc.getText(),
        isDirty: doc.isDirty,
        lifetime: Symbol(),
      });
      runtime.openFiles.add(uri);
    }

    const messages = (doc: typeof first) =>
      languages
        .getDiagnostics(doc.uri)
        .filter((item) => item.source === 'ts7-lit-analyzer')
        .map((item) => item.message);
    async function publish(specifier?: string, display?: 'valid' | 'partial') {
      const sources = new Map(documents.map((doc) => [doc.fileName, doc.text]));
      const next = candidate(sources);
      const registry = view();
      const current = {
        ...registry,
        observedImporters: [first.fileName],
        issues: specifier
          ? [
              {
                code: 'unresolved-module',
                moduleSpecifier: specifier,
                fileName: first.fileName,
                message: 'Missing import',
              },
            ]
          : [],
      };
      next.current = () => current;
      const analyze = next.templates.analyzeFile;
      next.templates.analyzeFile = async (file) => ({
        ...(await analyze(file)),
        diagnostics: display
          ? [
              {
                fileName: file,
                source: 'test',
                severity: 'error',
                message: display,
                range: {start: 0, end: 5},
              },
              ...(display === 'partial' && file === second.fileName
                ? [
                    {
                      fileName: file,
                      source: 'test',
                      severity: 'error' as const,
                      message: 'invalid range',
                      range: {start: 1, end: second.getText().length + 1},
                    },
                  ]
                : []),
            ]
          : [],
        issues:
          specifier && file === first.fileName
            ? [
                {
                  code: 'unsupported',
                  message: 'Uncertain markup',
                  range: {start: 0, end: specifier.length},
                },
              ]
            : [],
      });
      replace(async () => next);
      await analysis.execute({
        ...run,
        revision: ++runtime.revision,
        versions: acceptance.captureVersions(),
      });
      return next;
    }

    try {
      await publish('first');
      const original = runtime.coverage;
      assert.ok(original);
      assert.deepEqual(events.splice(0), [
        'discovery.incomplete',
        'analysis.incomplete',
      ]);
      assert.ok(
        !languages
          .getDiagnostics(first.uri)
          .some((item) => item.source === 'ts7-lit-analyzer')
      );

      documents[1].version++;
      for (const rejected of ['changed', undefined]) {
        const next = await publish(rejected, 'valid');
        assert.deepEqual(messages(first), []);
        assert.equal(next.disposed, 0);
        assert.equal(runtime.coverage, original);
        assert.deepEqual(events, []);
      }

      documents[1].version = second.version;
      await publish('first', 'valid');
      assert.deepEqual(events, []);
      assert.deepEqual(messages(second), ['valid']);
      const a = documents[0]!;
      const b = documents[1]!;
      const items = runtime.published.get(b.fileName)!.diagnostics;
      const updated = {
        ...(await candidate().templates.analyzeFile(a.fileName)),
        diagnostics: [],
      };
      output.clear([b.uri]);
      const restore = new Map([[b.uri, items]]);
      assert.equal(
        output.publish(
          [updated],
          [a],
          [{...b, version: b.version + 1}],
          restore
        ).status,
        'rejected'
      );
      assert.deepEqual(messages(first), ['valid']);
      assert.deepEqual(messages(second), []);
      assert.equal(
        output.publish([updated], [a], [b], restore).status,
        'accepted'
      );
      assert.deepEqual(messages(first), []);
      assert.deepEqual(messages(second), ['valid']);
      const invalid = {...items[0]!, range: {start: 1, end: b.text.length + 1}};
      assert.deepEqual(
        output.publish(
          [updated],
          [a],
          [b],
          new Map([[b.uri, [...items, invalid]]])
        ),
        {status: 'partial', skippedDiagnostics: 1}
      );
      assert.deepEqual(messages(second), ['valid']);
      const accepted = runtime.acceptedRevision;
      const previous = runtime.coverage;
      await publish(undefined, 'partial');
      assert.deepEqual(messages(first), ['partial']);
      assert.deepEqual(messages(second), ['partial']);
      assert.equal(runtime.coverage, previous);
      assert.equal(runtime.acceptedRevision, accepted);
      assert.equal(runtime.stale, true);
      assert.equal(runtime.acceptedRun, undefined);
      assert.deepEqual(events.splice(0), ['analysis.publicationPartial']);
      await publish('first');
      assert.deepEqual(messages(first), []);
      assert.deepEqual(messages(second), []);
      assert.equal(runtime.acceptedRevision, runtime.revision);
      assert.deepEqual(events, []);
      await publish();
      assert.deepEqual(events.splice(0), [
        'discovery.incomplete',
        'analysis.incomplete',
      ]);
      await publish();
      assert.deepEqual(events, []);
    } finally {
      await runtime.release();
      output.dispose();
    }
  });

  test('only accepted scope reductions drop both histories across scheduled and interactive work', async () => {
    const {analysis, run, doc, documents, events, replace, acceptance} =
      fixture();
    const {runtime} = run;
    const other = {
      ...doc,
      fileName: lib,
      uri: 'file:///lib/count.ts',
      lifetime: Symbol(),
    };
    const gap = {code: 'unsupported', message: 'Uncertain markup'};
    const missing = {
      code: 'unresolved-module',
      fileName: lib,
      message: 'Missing import',
    };
    const expected = ['discovery.incomplete', 'analysis.incomplete'];
    let controller: AbortController;
    let interrupt: (() => void) | undefined;

    function snapshot(open: boolean, generation: number) {
      const current = {
        ...view(generation),
        issues: open ? [missing] : [],
        observedImporters: open ? [app, lib] : [app],
      };
      const next = candidate();
      const analyze = next.templates.analyzeFile;
      next.current = () => current;
      next.templates.analyzeFile = async (file) => {
        interrupt?.();
        return {
          ...(await analyze(file)),
          generation,
          issues: file === lib ? [gap] : [],
        };
      };

      return next;
    }

    async function publish(open: boolean) {
      controller = new AbortController();
      if (open) {
        runtime.openFiles.add(other.uri);
        documents.splice(1, 1, other);
      } else {
        runtime.openFiles.delete(other.uri);
        documents.splice(1);
      }

      replace(async () => snapshot(open, 1));
      await analysis.execute({
        ...run,
        controller,
        revision: ++runtime.revision,
        versions: acceptance.captureVersions(),
      });
    }

    await publish(true);
    assert.deepEqual(events.splice(0), expected);
    const original = runtime.coverage;
    interrupt = () => controller.abort();
    await assert.rejects(publish(false), {name: 'AbortError'});
    assert.equal(runtime.coverage, original);
    interrupt = () => {
      throw new Error('failed check');
    };
    await assert.rejects(publish(false), /failed check/);
    assert.equal(runtime.coverage, original);
    interrupt = () => {
      runtime.revision++;
    };
    await publish(false);
    assert.equal(runtime.coverage, original);
    interrupt = undefined;
    await publish(true);
    assert.deepEqual(events, []);
    await publish(false);
    assert.equal(runtime.coverage?.analysis.size, 0);
    assert.equal(runtime.coverage?.discovery.size, 0);
    assert.deepEqual(events, []);

    await publish(true);
    assert.deepEqual(events.splice(0), expected);
    await analysis.feature(runtime, run.controller.signal, async (project) => {
      const enriched = snapshot(true, 2);
      project.current = enriched.current;
      project.templates.analyzeFile = enriched.templates.analyzeFile;
      return 'feature';
    });
    assert.equal(runtime.view?.generation, 2);
    assert.deepEqual(events, []);
    await runtime.release();
  });

  test('an interactive refresh shares coverage history until full release', async () => {
    const {analysis, run, session, events, replace, doc} = fixture();
    const {runtime} = run;
    const issue = {code: 'unsupported', message: 'Uncertain markup'};
    const enriched = {...view(2), issues: [issue]};
    const analyze = session.templates.analyzeFile;
    await analysis.execute(run);
    const value = await analysis.feature(
      runtime,
      run.controller.signal,
      async () => {
        session.current = () => enriched;
        session.templates.analyzeFile = async (file) => ({
          ...(await analyze(file)),
          generation: 2,
        });
        return 'feature';
      }
    );
    assert.equal(value, 'feature');
    assert.deepEqual(events.splice(0), ['discovery.incomplete']);

    replace(async () => {
      const next = candidate(new Map([[app, doc.text]]));
      const current = {...view(), issues: [issue]};
      next.current = () => current;
      return next;
    });
    await analysis.execute({...run, revision: ++runtime.revision});
    assert.deepEqual(events, []);
    await runtime.release();
    assert.equal(runtime.coverage, undefined);
    await analysis.execute({...run, revision: ++runtime.revision});
    assert.deepEqual(events, ['discovery.incomplete']);
    await runtime.release();
  });

  test('a rejected interactive publication cannot report recovery or return a feature', async () => {
    let accept = true;
    const {analysis, run, session, events} = fixture({
      clear() {},
      publish: () =>
        accept
          ? {status: 'accepted'}
          : {status: 'rejected', reason: 'missingDocument', fileName: app},
    });
    const {runtime} = run;
    const current = {
      ...view(),
      issues: [{code: 'unsupported', message: 'Uncertain markup'}],
    };
    session.current = () => current;
    await analysis.execute(run);
    const original = runtime.coverage;
    assert.deepEqual(events.splice(0), ['discovery.incomplete']);
    accept = false;
    const value = await analysis.feature(
      runtime,
      run.controller.signal,
      async () => {
        const clean = view(2);
        session.current = () => clean;
        const analyze = session.templates.analyzeFile;
        session.templates.analyzeFile = async (file) => ({
          ...(await analyze(file)),
          generation: 2,
        });
        return 'stale feature';
      }
    );

    assert.equal(value, undefined);
    assert.equal(runtime.coverage, original);
    assert.deepEqual(events, []);
    await runtime.release();
  });

  test('retries synchronization failures on the resident owner and keeps coverage on persistent lag', async () => {
    const {analysis, run, replace, session, refreshes, published} = fixture();
    const {runtime} = run;
    await analysis.execute(run);
    replace(async () => {
      if (refreshes.length === 1) throw new ServerSynchronizationError();
      return session;
    });
    await analysis.execute({...run, revision: ++runtime.revision});
    assert.deepEqual(refreshes, [session, session]);
    const coverage = runtime.coverage;
    analysis.invalidate(runtime);
    replace(async () => {
      throw new ServerSynchronizationError();
    });
    await assert.rejects(
      analysis.execute({
        ...run,
        revision: ++runtime.revision,
        controller: new AbortController(),
      }),
      /synchronized/
    );
    assert.equal(refreshes.length, 7);
    assert.equal(published.length, 2);
    assert.equal(runtime.coverage, coverage);
    assert.equal(runtime.serverProject, session);
    assert.equal(session.disposed, 0);
    assert.ok(runtime.stale);
    await runtime.release();
    assert.equal(session.disposed, 1);
  });

  test('cancellation stops synchronization retries', async () => {
    const controller = new AbortController();
    await assert.rejects(
      synchronizedProject(async () => {
        controller.abort();
        throw new ServerSynchronizationError();
      }, controller.signal),
      {name: 'AbortError'}
    );
  });

  test('a superseding edit after refresh prevents publication and coverage changes', async () => {
    const {analysis, run, doc, published, replace, session} = fixture();
    const {runtime} = run;
    await analysis.execute(run);
    const coverage = runtime.coverage;
    analysis.invalidate(runtime);
    const next = candidate();
    const analyze = next.templates.analyzeFile;
    next.templates.analyzeFile = async (file) => {
      doc.version++;
      return {
        ...(await analyze(file)),
        issues: [{code: 'unsupported', message: 'Uncertain markup'}],
      };
    };
    replace(async () => next);
    await analysis.execute({
      ...run,
      revision: ++runtime.revision,
      controller: new AbortController(),
    });
    assert.equal(runtime.serverProject, session);
    assert.equal(published.length, 1);
    assert.equal(runtime.coverage, coverage);
    assert.ok(runtime.stale);
    await runtime.release();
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

  test('checks one ordered batch and rejects missing, reordered or stale results', async () => {
    const session = candidate();
    const files = [app, lib];
    const signal = new AbortController().signal;
    const final = view(2);
    const batch = await session.templates.analyzeFiles(files);
    const expected = batch.map((item) => ({...item, generation: 2}));
    let calls = 0;
    session.templates.analyzeFiles = async (selection, options) => {
      calls++;
      assert.deepEqual(selection, files);
      assert.equal(options?.signal, signal);
      session.current = () => final;
      return expected;
    };
    assert.deepEqual(
      (await analyzeScope(session, files, signal)).results,
      expected
    );
    assert.equal(calls, 1);
    for (const invalid of [
      batch,
      expected.slice(1),
      expected.toReversed(),
      expected.map((item) => ({...item, projectId: 'other'})),
      expected.map((item) => ({...item, snapshotId: 'other'})),
    ]) {
      session.templates.analyzeFiles = async () => invalid;
      await assert.rejects(
        analyzeScope(session, files, signal),
        /final generation/
      );
    }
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
    const coverage = runtime.coverage;
    assert.ok(accepted);
    assert.ok(coverage);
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
    assert.equal(session.disposed, 0);
    assert.equal(runtime.view, accepted);
    pending.reject(new Error('analysis failed'));
    await result;
    assert.ok(connected());
    assert.equal(runtime.error, 'analysis failed');
    assert.deepEqual(errors, ['analysis.failed']);
    assert.equal(runtime.view, accepted);
    assert.equal(runtime.serverProject, session);
    assert.equal(runtime.coverage, coverage);
    assert.equal(runtime.acceptedRun, undefined);
    assert.ok(runtime.stale);
    assert.equal(replacement.disposed, 0);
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

  for (const stage of ['open', 'refresh', 'analysis', 'feature']) {
    test(
      'reports a pipe failure during ' + stage + ' to the active owner',
      async () => {
        const {analysis, run, session, connected, replace} = fixture();
        const fail = async (): Promise<never> => {
          throw Object.assign(new Error('broken pipe'), {code: 'EPIPE'});
        };
        if (stage === 'open') replace(fail);
        if (stage === 'refresh') {
          await analysis.execute(run);
          run.revision = ++run.runtime.revision;
          replace(fail);
        }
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
    const coverage = run.runtime.coverage;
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
    assert.equal(run.runtime.coverage, coverage);
  });
});

suite('Contributor validation', () => {
  test('an exclusion cannot outlive a change of program membership', async () => {
    const {analysis, run, acceptance, session, documents, doc} = fixture();
    const inputs = {
      configFileName: '/app/tsconfig.json',
      sources: [app],
      roots: [app],
      references: [],
      extendedConfigs: [],
    };
    session.inputs = () => inputs;
    await analysis.execute(run);
    const shared = {
      ...doc,
      fileName: lib,
      uri: 'file://' + lib,
      lifetime: Symbol(),
    };
    documents.push(shared);
    assert.ok(acceptance.isCurrent(run));
    run.runtime.candidateInputs = {...inputs, sources: [app, lib]};
    assert.ok(!acceptance.isCurrent(run));
    run.runtime.candidateInputs = undefined;
    session.inputs = () => ({...inputs, references: ['/lib']});
    assert.ok(!acceptance.isCurrent(run));
    session.inputs = () => ({...inputs, roots: [app, lib]});
    assert.ok(!acceptance.isCurrent(run));
    session.inputs = () => undefined;
    assert.ok(!acceptance.isCurrent(run));
    await run.runtime.release();
  });
  test('a late dependency failure and provider cannot replace a newer accepted result', async () => {
    const {analysis, run, acceptance, errors, session, published} = fixture();
    const {runtime} = run;
    await analysis.execute(run);
    const old = runtime.acceptedRun!;
    const gate = Promise.withResolvers<string>();
    const entered = Promise.withResolvers<void>();
    const pending = analysis.feature(
      runtime,
      new AbortController().signal,
      () => {
        entered.resolve();
        return gate.promise;
      }
    );
    await entered.promise;
    analysis.invalidate(runtime);
    await analysis.execute({
      ...run,
      revision: ++runtime.revision,
      controller: new AbortController(),
    });
    const latest = runtime.acceptedRun;
    assert.ok(latest && latest !== old);
    acceptance.handleFailure(old, new Error('late'));
    gate.resolve('obsolete hover');
    assert.equal(await pending, undefined);
    assert.equal(runtime.acceptedRun, latest);
    assert.equal(runtime.serverProject, session);
    assert.equal(published.length, 2);
    assert.deepEqual(errors, []);
    await runtime.release();
  });
});

suite('External contributor lifecycle', () => {
  let root: string;
  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'lit-inputs-')));
  });
  afterEach(async () => {
    await rm(root, {recursive: true, force: true});
  });

  test('observed membership checks only added physical paths and retires unused directory links', async () => {
    const real = join(root, 'actual');
    const link = join(root, 'link');
    await mkdir(real);
    await symlink(real, link);
    const files = Array.from({length: 64}, (_, i) => join(link, i + '.ts'));
    await Promise.all(files.map((path) => writeFile(path, 'export {};')));
    const original = {
      sources: files,
      roots: [],
      references: [],
      extendedConfigs: [],
      metadataFiles: [join(root, 'custom-elements.json')],
      resolutionFiles: [join(root, 'package.json')],
    };
    const watches = new ProjectWatches(() => {});
    const work: AnalyzerWork = {counts: {}, paths: [], decisions: []};
    const extra = join(root, 'extra.ts');
    await writeFile(extra, 'export {};');
    const owners = watches['directories'];
    try {
      const first = watches.retain(original, [], undefined, work);
      assert.ok(work.counts.physicalChecks! >= 64);
      const old = observedPaths(original);
      assert.ok(owners.has(real) && owners.has(link));
      assert.equal(sourceName(original, join(real, '0.ts')), files[0]);
      const added = {...original, sources: [extra, ...files.toReversed()]};
      work.counts.physicalChecks = 0;
      const second = watches.retain(added, [], original, work);
      first.dispose();
      assert.equal(work.counts.physicalChecks, 1);
      assert.ok(owners.has(real) && owners.has(link));
      assert.equal(sourceName(added, join(real, '0.ts')), files[0]);
      const reduced = {...added, sources: [extra]};
      work.counts.physicalChecks = 0;
      const third = watches.retain(reduced, [], added, work);
      second.dispose();
      assert.equal(work.counts.physicalChecks, 0);
      assert.ok(!owners.has(real) && !owners.has(link));
      assert.equal(owners.size, 1);
      assert.equal(observedPaths(original), old);
      assert.ok(old.paths.has(join(real, '0.ts')));
      assert.equal(sourceName(reduced, join(real, '0.ts')), undefined);
      assert.ok(!observedPaths(reduced).links.size);
      const separate = watches.retain(
        {...original, sources: [...files], roots: []},
        [],
        original,
        work
      );
      assert.ok(work.counts.physicalChecks >= 64);
      separate.dispose();
      third.dispose();
      assert.equal(owners.size, 0);
    } finally {
      watches.dispose();
    }
  });

  test('one directory watch survives replacement, link aliases and the last deletion', async () => {
    const source = join(root, 'external.ts');
    const alias = join(root, 'alias.ts');
    await writeFile(source, 'original');
    await symlink(source, alias);
    const inputs = {
      sources: [source],
      roots: [],
      references: [],
      extendedConfigs: [],
    };
    assert.equal(sourceName(inputs, alias), source);
    assert.equal(sourceName(inputs, source.toUpperCase()), source);
    const watches = new ProjectWatches(() => {});
    try {
      const first = watches.retain(inputs, []);
      const second = watches.retain(inputs, []);
      const owners = watches['directories'];
      assert.equal(owners.size, 1);
      assert.equal(owners.get(root)?.owners, 2);
      first.dispose();
      assert.equal(owners.get(root)?.owners, 1);
      const replacement = watches.retain({...inputs, sources: []}, [source]);
      second.dispose();
      assert.equal(owners.get(root)?.owners, 1);
      replacement.dispose();
      assert.equal(owners.size, 0);
    } finally {
      watches.dispose();
    }
  });

  test('watches a source named through a leaf link in both directions and checks canonical text', async () => {
    const target = join(root, 'target');
    const packageDir = join(root, 'pkg');
    await mkdir(target);
    await mkdir(packageDir);
    const file = join(target, 'original.ts');
    const alias = join(packageDir, 'linked.ts');
    await writeFile(file, 'changed');
    await symlink(file, alias);
    const inputs = {
      sources: [alias, app],
      roots: [app],
      references: [],
      extendedConfigs: [],
    };
    assert.equal(sourceName(inputs, file), alias);
    assert.equal(sourceName(inputs, alias), alias);
    const watches = new ProjectWatches(() => {});
    const {analysis, run, session, published} = fixture();
    analysis.watches = watches;
    run.runtime.restoreFiles.add(file);
    try {
      analysis['host'].connection.openProject = async (
        _owner,
        _files,
        _signal,
        options
      ) => {
        const extra = await options!.inspectInputs!(inputs);
        assert.equal(extra?.get(alias), 'changed');
        return session;
      };
      await analysis.execute(run);
      assert.equal(published.length, 1);
      const owners = watches['directories'];
      assert.ok(owners.has(target));
      assert.ok(owners.has(packageDir));
      await run.runtime.release();
      assert.equal(owners.size, 0);
    } finally {
      watches.dispose();
    }
  });

  test('watches a directory link itself as well as its contributing file', async () => {
    const target = join(root, 'actual');
    const alias = join(root, 'alias');
    await mkdir(target);
    await symlink(target, alias, 'dir');
    const file = join(target, 'component.ts');
    await writeFile(file, 'source');
    const logical = join(alias, 'component.ts');
    const inputs = {
      sources: [logical],
      roots: [],
      references: [],
      extendedConfigs: [],
    };
    const watches = new ProjectWatches(() => {});
    try {
      const current = watches.retain(inputs, []);
      const owners = watches['directories'];
      assert.ok(owners.has(root));
      assert.ok(owners.has(alias));
      assert.ok(owners.has(target));
      assert.equal(sourceName(inputs, file), logical);
      current.dispose();
      assert.equal(owners.size, 0);
    } finally {
      watches.dispose();
    }
  });

  for (const first of [
    'disk',
    'buffer',
    'admission',
    'admission with disk event',
  ])
    test(
      'a dirty hidden contributor vetoes older disk text, first ' + first,
      async () => {
        const source = join(root, 'hidden.ts');
        await writeFile(source, 'old');
        const model = await workspace.openTextDocument(Uri.file(source));
        const {analysis, session, run, published} = fixture();
        const inputs = {
          sources: [app, source],
          roots: [app],
          references: [],
          extendedConfigs: [],
        };
        const edit = new WorkspaceEdit();
        edit.replace(
          model.uri,
          new Range(model.positionAt(0), model.positionAt(3)),
          'new'
        );
        const late = first.startsWith('admission');
        const change = async () => {
          assert.ok(await workspace.applyEdit(edit));
          assert.ok(model.isDirty);
        };
        if (first === 'disk' || first === 'admission with disk event')
          run.runtime.restoreFiles.add(source);
        if (!late) {
          await change();
          run.runtime.hiddenChange = true;
        }
        if (first === 'buffer') run.runtime.restoreFiles.add(source);
        let attempts = 0;
        analysis['host'].connection.openProject = async (
          _owner,
          files,
          _signal,
          options
        ) => {
          attempts++;
          assert.deepEqual(files, [app]);
          if (late && attempts === 1) await change();
          const extra = await options!.inspectInputs!(inputs);
          assert.ok(!options!.expected!.has(source));
          assert.equal(extra?.get(source), 'new');
          // The first lease still has the text from before the model update.
          if (late && attempts === 1)
            throw new ServerSynchronizationError(source);
          return session;
        };
        try {
          await analysis.execute(run);
          assert.equal(attempts, late ? 2 : 1);
          assert.equal(published.length, 1);
          assert.deepEqual(
            published[0]!.map((result) => result.fileName),
            [app]
          );
        } finally {
          await run.runtime.release();
          await model.save();
        }
      }
    );

  test('reactivation checks current disk text and preserves tracked overlays', async () => {
    const {analysis, session, run, doc, published} = fixture();
    const source = join(root, 'external.ts');
    await writeFile(source, '\uFEFFlatest');
    await run.runtime.release();
    const inputs = {
      sources: [source, app],
      roots: [app],
      references: [],
      extendedConfigs: [],
    };
    analysis['host'].connection.openProject = async (
      _owner,
      _files,
      _signal,
      options
    ) => {
      const extra = await options!.inspectInputs!(inputs);
      assert.equal(options!.expected!.get(app), doc.text);
      assert.deepEqual(extra, new Map([[source, 'latest']]));
      return session;
    };
    await analysis.execute(run);
    assert.equal(published.length, 1);
    assert.ok(!run.runtime.reactivating);
    await run.runtime.release();
  });

  test('a disk I/O error cannot masquerade as deletion and a subsequent edit can recover', async () => {
    const {analysis, session, run, published} = fixture();
    const {runtime} = run;
    runtime.restoreFiles.add(root);
    await assert.rejects(analysis.execute(run), {code: 'EISDIR'});
    assert.equal(published.length, 0);
    assert.ok(runtime.restoreFiles.has(root));
    runtime.restoreFiles.clear();
    const source = join(root, 'latest.ts');
    runtime.restoreFiles.add(source);
    await writeFile(source, 'latest');
    analysis['host'].connection.openProject = async (
      _owner,
      _files,
      _signal,
      options
    ) => {
      assert.equal(options!.expected!.get(source), 'latest');
      assert.ok(!options!.absent!.has(source));
      return session;
    };
    await analysis.execute({...run, revision: ++runtime.revision});
    assert.equal(published.length, 1);
    assert.equal(runtime.restoreFiles.size, 0);
    await runtime.release();
  });

  test('a superseded acquisition cannot publish its older disk read or release the replacement watch', async () => {
    const {analysis, session, run, published, cleared} = fixture();
    const {runtime} = run;
    const source = join(root, 'shared.ts');
    const inputs = {
      sources: [source],
      roots: [],
      references: [],
      extendedConfigs: [],
    };
    const first = candidate();
    const held = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    const watches = new ProjectWatches(() => {});
    analysis.watches = watches;
    analysis['host'].connection.openProject = async (
      _owner,
      _files,
      _signal,
      options
    ) => {
      await options!.inspectInputs!(inputs);
      if (options!.expected!.get(source) === 'first') {
        entered.resolve();
        await held.promise;
        return first;
      }
      assert.equal(options!.expected!.get(source), 'replacement');
      return session;
    };
    try {
      runtime.restoreFiles.add(source);
      await writeFile(source, 'first');
      const pending = analysis.execute(run);
      await entered.promise;
      run.controller.abort();
      await writeFile(source, 'replacement');
      await analysis.execute({
        ...run,
        revision: ++runtime.revision,
        controller: new AbortController(),
      });
      const accepted = runtime.acceptedRun;
      assert.ok(accepted);
      held.resolve();
      await pending;
      assert.equal(first.disposed, 1);
      assert.equal(runtime.acceptedRun, accepted);
      assert.equal(runtime.serverProject, session);
      assert.equal(watches['directories'].get(root)?.owners, 1);
      assert.deepEqual(cleared, []);
      assert.equal(published.length, 1);
      await runtime.release();
      assert.equal(watches['directories'].size, 0);
    } finally {
      held.resolve();
      watches.dispose();
    }
  });
});
