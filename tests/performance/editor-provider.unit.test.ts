import assert from 'node:assert/strict';
import {test, vi} from 'vitest';
import {
  providerSamples,
  traceProviders,
  type ProviderLogger,
} from './editor/performance.js';
import {verifyProviders} from './provider-evidence.js';
import {render, type Report} from './reporting/report.js';
import {readReport} from './reporting/replay.js';

test('warm provider samples exclude the first call and both response checks', async () => {
  let now = 0;
  const checked: number[] = [];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const ok: typeof assert.ok = assert.ok;
  const presence = vi.spyOn(assert, 'ok').mockImplementation((value) => {
    now += 100;
    ok(value);
  });
  let calls = 0;
  const samples = await providerSamples(
    2,
    async () => {
      now += ++calls;
      return calls;
    },
    (value) => {
      now += 200;
      checked.push(value);
    }
  );
  assert.equal(presence.mock.calls.length, 3);
  assert.deepEqual(checked, [1, 2, 3]);
  assert.deepEqual(samples, [2, 3]);
});

function setup() {
  const logger: ProviderLogger = {setLevel: vi.fn(), debug: vi.fn()};
  const trace = traceProviders(logger);
  const document = {version: 3, fileName: '/project/example.ts'};
  const point = {
    id: 9,
    kind: 'hover',
    version: 3,
    offset: 6,
    file: document.fileName,
    outcome: 'returned',
    results: 1,
    waitingMs: 2,
    executionMs: 4,
  };
  const send = (changes: Record<string, unknown> = {}) =>
    logger.debug('work.feature', {...point, ...changes});
  const start = () => trace.begin('hover', 'hover', document, 6);
  return {trace, document, send, start};
}

test('only the current successful request contributes provider evidence and both views preserve it', () => {
  const {start, send, trace} = setup();
  send();
  const done = start();
  send({id: 1, offset: 0});
  send({id: 2, kind: 'definition'});
  send({id: 3, file: 'other.ts'});
  send({id: 4, version: 2});
  send();
  done();
  const providers = trace.points;
  verifyProviders(providers, {hover: 1});
  assert.equal(providers[0].file, 'example.ts');
  assert.throws(() => verifyProviders(providers, {hover: 2}));
  assert.throws(() =>
    verifyProviders([...providers, ...providers], {hover: 2})
  );
  const report: Report = {
    schemaVersion: 2,
    command: [],
    selection: [],
    results: {
      editor: {
        status: 'measured',
        reason: 'ok',
        attempts: [
          {head: {samples: [], summary: {}, observations: {providers}}},
        ],
      },
    },
  };
  const saved = readReport(render(report, 'json'));
  assert.match(render(saved, 'markdown'), /\| hover \| head \| 1 \| 2 \| 4 \|/);
  assert.match(render(saved, 'terminal'), /Median wait ms/);
});

test('a provider request cannot be replaced by stale, cancelled, held, incomplete or ambiguous work', () => {
  for (const changes of [
    {outcome: 'stale'},
    {outcome: 'cancelled'},
    {results: 0},
    {holdMs: 50},
    {waitingMs: undefined},
    {executionMs: -1},
    {version: 1},
  ]) {
    const {start, send} = setup();
    const finish = start();
    send(changes);
    assert.throws(finish);
  }
  const {start, send, document} = setup();
  const empty = start();
  assert.throws(empty);
  send();
  send();
  assert.throws(empty);
  const outdated = start();
  send();
  document.version++;
  assert.throws(outdated);
});
