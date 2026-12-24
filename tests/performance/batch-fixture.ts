import assert from 'node:assert/strict';
import {mkdirSync, symlinkSync, writeFileSync} from 'node:fs';
import {basename, join} from 'node:path';
import type {RulePolicy} from '../../packages/analyzer-core/dist/template/rule-engine/policy.js';
import type {
  RegistryView,
  TemplateAnalysisResult,
  TemplateAnalysisSession,
} from '../../packages/analyzer-core/dist/index.js';
import {largeProject} from './large.js';

type Host = 'cli' | 'editor';
type Arm = 'batch' | 'sequential';
type Input = {name: string; text: string};
type TraceEntry = {file: string; generation: number};

export const sizes = {cli: [1, 16], editor: [1, 4]};

export function consumers(host: Host) {
  return Array.from({length: sizes[host][1]}, (_, i) => {
    const name =
      host === 'cli' ? 'consumer-' + String(i).padStart(2, '0') : 'ABCD'[i];
    const tags = host === 'cli' ? [0, i + 1] : [i];
    const text = [
      "import {html} from 'lit';",
      ...tags.map((id) => "import './card-" + id + ".js';"),
      ...tags.map(
        (id) =>
          'html`<perf-card-' + id + " .count=${'bad'}></perf-card-" + id + '>`;'
      ),
    ].join('\n');
    return {name: name + '.ts', text};
  });
}

export function prepareWorkspace(dir: string, host: Host) {
  const {options} = largeProject();
  const inputs = consumers(host);
  mkdirSync(dir);
  symlinkSync(
    join(options.currentDirectory, 'node_modules'),
    join(dir, 'node_modules'),
    'dir'
  );
  const components =
    host === 'cli' ? options.files : options.files.slice(0, inputs.length);
  for (const {fileName, text} of components)
    writeFileSync(join(dir, basename(fileName)), text);
  for (const {name, text} of inputs) writeFileSync(join(dir, name), text);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({type: 'module'}));
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        module: 'NodeNext',
        target: 'ESNext',
        types: [],
      },
      include: ['*.ts'],
    })
  );
}

// Wrap a real visitor factory only in the work-count trial. A retry executes it
// again, even if the checker can answer from a cache without any RPC.
export function traceRules(session: TemplateAnalysisSession) {
  const entries: TraceEntry[] = [];
  const instrumented = session as unknown as {selectPolicy: () => RulePolicy};
  const rule = instrumented.selectPolicy().active.find((item) => item.create);
  assert.ok(rule?.create);
  const create = rule.create;
  rule.create = function (context, reporter) {
    entries.push({
      file: basename(context.fileName),
      generation: context.view.generation,
    });
    return create.call(this, context, reporter);
  };
  return entries;
}

export async function analyze(
  session: TemplateAnalysisSession,
  files: readonly string[],
  arm: Arm,
  current?: () => RegistryView | undefined
) {
  if (arm === 'batch') return session.analyzeFiles(files);
  assert.equal(arm, 'sequential');
  const results = [];
  for (const file of files) results.push(await session.analyzeFile(file));
  // Only the editor needs to bring earlier results to the final view.
  if (current) {
    const view = current();
    assert.ok(view);
    const generation = view.generation;
    for (const [i, result] of results.entries()) {
      if (result.generation !== generation)
        results[i] = await session.analyzeFile(files[i]);
    }
  }
  return results;
}

export function verify(
  results: readonly TemplateAnalysisResult[],
  inputs: readonly Input[],
  view: RegistryView,
  requireFinal: boolean
) {
  assert.equal(results.length, inputs.length);
  for (const [i, result] of results.entries()) {
    const {name, text} = inputs[i];
    assert.equal(basename(result.fileName), name);
    assert.equal(result.projectId, view.project.id);
    assert.equal(result.snapshotId, view.snapshotId);
    if (requireFinal) assert.equal(result.generation, view.generation);
    assert.deepEqual(result.issues, []);
    const ranges = [...text.matchAll(/\.count=\$\{'(\w+)'\}/g)];
    assert.ok(ranges.length);
    assert.equal(result.diagnostics.length, ranges.length);
    for (const [j, diagnostic] of result.diagnostics.entries()) {
      const match = ranges[j];
      assert.equal(diagnostic.source, 'no-incompatible-type-binding');
      assert.equal(diagnostic.fileName, result.fileName);
      assert.equal(diagnostic.severity, 'error');
      assert.equal(
        diagnostic.message,
        `Type '"${match[1]}"' is not assignable to 'number'.`
      );
      assert.deepEqual(diagnostic.range, {
        start: match.index + 1,
        end: match.index + 6,
      });
    }
  }
}

export function verifyTrace(
  trace: readonly TraceEntry[],
  inputs: readonly Input[],
  generation: number,
  retries: boolean
) {
  const files = inputs.map(({name}) => name);
  const order = retries ? [...files, ...files.slice(0, -1)] : files;
  assert.deepEqual(
    trace.map(({file}) => file),
    order
  );
  const final = trace.slice(-files.length);
  assert.ok(final.every((entry) => entry.generation === generation));
  if (retries) {
    for (let i = 1; i < files.length; i++)
      assert.ok(trace[i].generation > trace[i - 1].generation);
  }
}
