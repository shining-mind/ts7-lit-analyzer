import assert from 'node:assert/strict';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {editCount, verifyTypingTrace} from './work.mjs';
import {tsImport} from 'tsx/esm/api';

// The published results use the pinned checkout in the report. A current
// rerun uses the checked-in reference workspace and today's test drivers.
const {extensionRoot, testHost} = await tsImport(
  '../../../packages/vscode-extension/test/helpers/native-preview.js',
  import.meta.url
);
const {prepareReferenceWorkspace} = await tsImport(
  '../../../tests/helpers/editor-acceptance.js',
  import.meta.url
);
const {summarize} = await tsImport(
  '../../../tests/performance/statistics.js',
  import.meta.url
);

const {runTests} = createRequire(join(extensionRoot, 'package.json'))(
  '@vscode/test-electron'
);
const {values} = parseArgs({
  options: {
    size: {type: 'string', default: '2000'},
    pairs: {type: 'string', default: '6'},
    edits: {type: 'string'},
    output: {type: 'string'},
    intervals: {type: 'boolean'},
    work: {type: 'boolean'},
    trace: {type: 'boolean'},
    control: {type: 'boolean'},
  },
});
const intervals = values.intervals || values.work || values.control;
assert.ok(
  !values.trace || (!intervals && values.output),
  'Use --trace with --output for a typing trace'
);
const diagnostic = values.work || values.trace;
assert.ok(
  !(values.control && values.work),
  'Choose either --control or --work'
);
const size = Number(values.size),
  pairs = Number(values.pairs),
  edits = editCount(values.edits, intervals);
if (intervals) assert.ok(size >= 32, 'Import trials require --size >= 32');
assert.ok(
  Number.isSafeInteger(pairs) && pairs > 0,
  'Expected a positive --pairs count'
);
const parse = async (path) => JSON.parse(await readFile(path, 'utf8'));
async function local(name) {
  const value = process.env[name];
  assert.ok(
    value,
    'Set ' + name + ' to a local path. See the editor performance report.'
  );
  return realpath(value);
}
async function extension(name, expected) {
  const path = await local(name);
  const pkg = await parse(join(path, 'package.json'));
  assert.equal((pkg.publisher + '.' + pkg.name).toLowerCase(), expected);
  return {path, version: pkg.version};
}
const executable = await local('LIT_EDITOR_EXECUTABLE');
const legacy =
  values.control || diagnostic
    ? undefined
    : await extension('LIT_LEGACY_EXTENSION', 'runem.lit-plugin');
const preview = await extension(
  'LIT_NATIVE_PREVIEW_EXTENSION',
  'typescriptteam.native-preview'
);
const root = await realpath(await mkdtemp(join(tmpdir(), 'lp')));
const data = {
  size,
  pairs,
  edits,
  legacy: legacy?.version,
  preview: preview.version,
  runs: [],
};
try {
  const workspace = await prepareReferenceWorkspace(join(root, 'workspace'), {
    size,
    material: true,
  });
  // Remove the manual test's debug and SDK overrides for both arms.
  await writeFile(join(workspace, '.vscode/settings.json'), '{}');
  if (intervals) {
    const search = join(workspace, 'apps/playground/search');
    const file = join(search, 'src/filters.ts');
    await writeFile(
      file,
      (await readFile(file, 'utf8')) +
        [
          "const counterCheck: number = 'type marker';",
          'export class Gauge extends LitElement { count = 0; }',
          "customElements.define('x-gauge', Gauge);",
          "html`<x-gauge .count=${'bad'}></x-gauge>`;",
        ].join('\n') +
        '\n'
    );
  }
  const pkg = await parse(join(workspace, 'package.json'));
  data.versions = {...pkg.dependencies, ...pkg.devDependencies};

  for (let pair = 0; pair < pairs; pair++) {
    const order = pair % 2 ? ['legacy', 'ts7'] : ['ts7', 'legacy'];
    const modes = values.control ? ['control'] : diagnostic ? ['ts7'] : order;
    for (const mode of modes) {
      const native = mode !== 'legacy';
      const isolate = join(root, 'r');
      const profile = join(isolate, 'p');
      const extensions = join(isolate, 'extensions');
      const result = join(isolate, 'sample.json');
      await mkdir(join(profile, 'User'), {recursive: true});
      await mkdir(extensions);
      let development;
      if (native) {
        const path = join(extensions, basename(preview.path));
        await cp(preview.path, path, {recursive: true});
        development = values.control ? path : extensionRoot;
      } else {
        development = legacy.path;
      }
      const settings = {
        'files.autoSave': 'off',
        'editor.wordBasedSuggestions': 'off',
        'js/ts.experimental.useTsgo': native,
        ...(native && {
          'js/ts.tsdk.path': join(workspace, 'node_modules/typescript'),
        }),
        'typescript.disableAutomaticTypeAcquisition': true,
        'ts7LitAnalyzer.logging.level': diagnostic ? 'debug' : 'normal',
        'chat.disableAIFeatures': true,
        'extensions.autoUpdate': false,
        'extensions.autoCheckUpdates': false,
        'telemetry.telemetryLevel': 'off',
        'update.mode': 'none',
        'git.enabled': false,
        'workbench.startupEditor': 'none',
        'http.proxy': 'http://127.0.0.1:1',
        'http.proxySupport': 'override',
      };
      await writeFile(
        join(profile, 'User/settings.json'),
        JSON.stringify(settings)
      );
      await runTests({
        ...testHost(
          executable,
          [
            workspace,
            '--user-data-dir=' + profile,
            '--extensions-dir=' + extensions,
            '--disable-background-networking',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
            '--proxy-server=http://127.0.0.1:1',
            '--disable-updates',
            '--skip-welcome',
            '--skip-release-notes',
            '--new-window',
          ],
          false
        ),
        extensionDevelopmentPath: development,
        extensionTestsPath: join(
          import.meta.dirname,
          intervals ? 'imports.mjs' : 'driver.mjs'
        ),
        extensionTestsEnv: {
          PERF_MODE: mode,
          PERF_EDITS: String(edits),
          PERF_RESULT: result,
          PERF_WORK: values.work ? '1' : '0',
          PERF_TRACE: values.trace ? '1' : '0',
        },
      });
      const sample = await parse(result);
      assert.equal(sample.mode, mode);
      if (native) assert.equal(sample.sdk, data.versions.typescript);
      if (data.runs.length) assert.equal(sample.editor, data.runs[0].editor);
      data.runs.push(sample);
      console.log(
        'Finished',
        mode,
        pair + 1,
        '/',
        pairs,
        'cold (ms)',
        sample.times?.cold[0] ?? 'intervals'
      );
      await rm(isolate, {recursive: true, force: true, maxRetries: 3});
    }
  }
  const summary = {};
  if (!intervals && !values.trace)
    for (const mode of ['legacy', 'ts7']) {
      const runs = data.runs.filter((run) => run.mode === mode);
      const metrics = summarize(runs.map((run) => run.times));
      summary[mode] = metrics;
      for (const [key, value] of Object.entries(metrics)) {
        const retries = runs
          .flatMap((run) => run.attempts[key])
          .filter((n) => n > 1);
        value.retried = retries.length;
        value.count = pairs * runs[0].times[key].length;
      }
    }
  data.summary = summary;
  console.log(
    'Comparison',
    JSON.stringify({
      ...data,
      runs: intervals ? data.runs : undefined,
      editor: data.runs[0].editor,
      sdk: data.runs.find((run) => run.sdk)?.sdk,
    })
  );
  if (values.output)
    await writeFile(
      resolve(values.output),
      JSON.stringify(data, null, 2) + '\n',
      {flag: 'wx'}
    );
  if (values.trace)
    for (const run of data.runs)
      console.log('Verified trace edits', verifyTypingTrace(run));
} finally {
  await rm(root, {recursive: true, force: true, maxRetries: 3});
}
