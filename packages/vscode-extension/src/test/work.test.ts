import {suite, test} from 'vitest';
import assert from 'node:assert/strict';
import type {
  AnalyzerWork,
  ServerConnection,
} from '@ts7-lit-analyzer/analyzer-core/server';
import type {LogOutputChannel} from 'vscode';
import {EditorWork} from '../host/work.js';
import {ExtensionLogger} from '../host/logging.js';
import {ProjectRuntime} from '../host/project-runtime.js';

function setupWork() {
  const traces: AnalyzerWork[] = [];
  const lines: string[] = [];
  const logger = new ExtensionLogger('debug', {
    info: (line: string) => lines.push(line),
    error: (line: string) => lines.push(line),
    dispose() {},
  } as unknown as LogOutputChannel);
  const connection = {
    withWork<T>(work: AnalyzerWork, run: () => T) {
      traces.push(work);
      return run();
    },
  } as ServerConnection;
  const work = new EditorWork(logger, connection);
  function project(key: string) {
    return new ProjectRuntime({
      key,
      kind: 'configured',
      currentDirectory: '/workspace',
    });
  }
  function records(name: string) {
    const prefix = '[DEBUG] work.' + name + ' ';
    return lines
      .filter((line) => line.startsWith(prefix))
      .map(
        (line) =>
          JSON.parse(line.slice(prefix.length)) as Record<string, unknown>
      );
  }
  function trigger(fileName: string) {
    return work.event('edit', {fileName, version: 2, isDirty: true});
  }
  return {logger, work, lines, traces, project, records, trigger};
}

suite('Debug work accounting', () => {
  test('a cancelled query reports its whole drain separately from the response and shared work', async () => {
    const {work, records, traces, project, trigger} = setupWork();
    const a = project('a');
    const b = project('b');
    const gate = Promise.withResolvers<void>();
    work.note(a, trigger('a.ts'));
    const delayed = work.analysis(a, async () => {
      const active = work.counters(a)!;
      active.counts.acquisitions = 1;
      await gate.promise;
      active.counts.templateFiles = 2;
      a.revision++;
    });
    const trace = work.feature(a, 'hover', 'a.ts', 2, 42)!;
    const pending = trace.execute(async () => {
      trace.work.counts.queries = 1;
      await gate.promise;
      trace.work.counts.enriched = 2;
    });
    trace.finish('cancelled');
    trace.finish('returned', 1);
    assert.deepEqual(records('feature'), []);
    work.note(b, trigger('b.ts'));
    await work.analysis(b, async () => {
      const active = work.counters(b)!;
      active.counts.acquisitions = 2;
      assert.notEqual(active, work.counters(a));
      work.publication(b, 'partial', 3);
    });
    gate.resolve();
    await Promise.all([pending, delayed]);
    assert.equal(traces.length, 3);
    const [other, first] = records('analysis');
    assert.ok(other && first);
    assert.notEqual(first.project, other.project);
    assert.equal(first.outcome, 'cancelled');
    assert.equal(other.outcome, 'partial');
    assert.equal(other.kept, 3);
    assert.deepEqual(first.counts, {acquisitions: 1, templateFiles: 2});
    assert.deepEqual(other.counts, {acquisitions: 2});
    const rows = records('feature');
    assert.equal(rows.length, 1);
    const row = rows[0]!;
    assert.equal(row.project, first.project);
    assert.equal(row.run, first.id);
    assert.equal(row.outcome, 'cancelled');
    assert.equal(row.kind, 'hover');
    assert.equal(row.offset, 42);
    assert.deepEqual(row.counts, {queries: 1, enriched: 2});
    assert.ok(Number(row.responseMs) <= Number(row.durationMs));
    assert.ok(
      Math.abs(
        Number(row.durationMs) - Number(row.executionMs) - Number(row.waitingMs)
      ) <= 0.02
    );
  });

  test('leaving debug closes the accounting session including operations that finish after re-enabling', async () => {
    const {logger, work, records, lines, traces, project, trigger} =
      setupWork();
    const runtime = project('app');
    const event = trigger('app.ts');
    const gate = Promise.withResolvers<void>();
    const pending = work.analysis(runtime, () => gate.promise);
    const feature = work.feature(runtime, 'definition', 'app.ts', 2, 5)!;
    lines.length = 0;
    for (const level of ['normal', 'verbose'] as const) {
      logger.setLevel(level);
      assert.equal(trigger('quiet.ts'), undefined);
      work.note(runtime, event);
      assert.equal(work.counters(runtime), undefined);
      assert.equal(work.feature(runtime, 'hover', 'quiet.ts', 1, 5), undefined);
      let called = false;
      await work.analysis(runtime, async () => {
        called = true;
      });
      assert.equal(called, true);
    }
    assert.equal(lines.length, 0);
    assert.equal(traces.length, 1);
    logger.setLevel('debug');
    assert.equal(work.counters(runtime), undefined);
    work.note(runtime, event);
    gate.resolve();
    feature.finish('returned', 1);
    await pending;
    assert.equal(lines.length, 0);
    await work.analysis(runtime, async () => {
      runtime.error = 'failed';
    });
    assert.equal(records('analysis')[0]?.eventCount, 0);
    assert.equal(records('analysis')[0]?.outcome, 'failed');
    assert.equal(traces.length, 2);
  });

  test('a previous successful revision does not turn a failed or rejected attempt into acceptance', async () => {
    const {work, project, records} = setupWork();
    const runtime = project('a');
    runtime.revision = runtime.acceptedRevision = 2;
    runtime.stale = false;
    await work.analysis(runtime, async () => {
      work.publication(runtime, 'accepted', 1);
    });
    await assert.rejects(
      work.analysis(runtime, async () => {
        throw new Error('test failure');
      }),
      /test failure/
    );
    await work.analysis(runtime, async () => {
      work.publication(runtime, 'rejected', 0);
    });
    assert.deepEqual(
      records('analysis').map((row) => row.outcome),
      ['accepted', 'failed', 'rejected']
    );
  });
});
