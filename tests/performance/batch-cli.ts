import assert from 'node:assert/strict';
import {basename} from 'node:path';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '../../packages/analyzer-core/dist/index.js';
import {
  findConfig,
  selectFiles,
} from '../../packages/analyzer-cli/dist/selection.js';
import {renderReport} from '../../packages/analyzer-cli/dist/report.js';
import {analyze, consumers, traceRules, verify} from './batch-fixture.js';

const [, , argument, size, mode] = process.argv;
assert.ok(argument === 'batch' || argument === 'sequential');
const arm: 'batch' | 'sequential' = argument;
const inputs = consumers('cli').slice(0, Number(size));
const collectTiming = mode === 'counters';
const cwd = process.cwd();
const samples: Record<'coldTotal' | 'first' | 'warm', number[]> = {
  coldTotal: [],
  first: [],
  warm: [],
};
const work: Record<
  string,
  {
    client: Record<string, number>;
    trace: {file: string; generation: number}[];
    finalGeneration: number;
  }
> = {};
const start = performance.now();
const registry = await createRegistrySession({
  mode: 'consumer',
  eagerness: 'lazy',
  configFileName: findConfig(cwd),
  currentDirectory: cwd,
  collectTiming,
});
try {
  const names = inputs.map(({name}) => name);
  const files = await selectFiles(cwd, names, registry);
  const session = createTemplateAnalysisSession(registry);
  const trace = collectTiming ? traceRules(session) : undefined;
  async function check(phase: 'first' | 'warm') {
    const before = collectTiming
      ? (await registry.getTimingInfo()).totals
      : undefined;
    const begin = performance.now();
    if (arm === 'sequential' && phase === 'first') {
      await registry.collectScope(files, {projectSourcesOnly: true});
    }
    const results = await analyze(session, files, arm);
    const end = performance.now();
    const view = registry.current();
    assert.ok(view);
    if (collectTiming) {
      assert.ok(before);
      assert.ok(trace);
      const after = await registry.getTimingInfo();
      assert.ok(after.enabled);
      const keys = [
        'requestCount',
        'bytesSent',
        'bytesReceived',
        'sourceFilesFetched',
        'nodesMaterialized',
      ] as const;
      const client = Object.fromEntries(
        keys.map((key) => [key, after.totals[key] - before[key]])
      );
      assert.deepEqual(new Set(trace.map(({file}) => file)), new Set(names));
      if (arm === 'batch')
        assert.ok(
          trace.every(({generation}) => generation === view.generation)
        );
      work[phase] = {
        client,
        trace: trace.splice(0),
        finalGeneration: view.generation,
      };
    } else {
      samples[phase].push(end - begin);
      if (phase === 'first') samples.coldTotal.push(end - start);
    }
    verify(results, inputs, view, arm === 'batch');
    return results;
  }
  const first = await check('first');
  assert.deepEqual(
    files.map((file) => basename(file)),
    names
  );
  for (let i = 0; i < (collectTiming ? 1 : 20); i++) await check('warm');
  const diagnostics = first.flatMap((result) => result.diagnostics);
  const report = {
    fileCount: files.length,
    diagnostics,
    issues: first.flatMap((result) => result.issues),
    // verify() established that every finding in this replay is an error.
    outcome: {
      errors: diagnostics.length,
      warnings: 0,
      issues: 0,
      reasons: [{kind: 'errors'}],
      status: 1,
    } as const,
  };

  const output = await renderReport(report, cwd, {
    format: 'list',
    color: false,
  });
  console.log(JSON.stringify({samples, work, output}));
} finally {
  await registry.dispose();
}
