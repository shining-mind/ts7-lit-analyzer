import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runTests} from '@vscode/test-electron';
import {prepareEditorProject} from '../../../../tests/fixtures/editor-acceptance.mjs';
import {
  configure,
  extensionRoot,
  installExtensions,
  nativePreview,
  repository,
  testHost,
} from '../../.test-dist/helpers/native-preview.js';

const native = await nativePreview();

async function verify(size) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lit-ep-')));
  try {
    const workspace = await prepareEditorProject(
      join(root, 'sample project'),
      size
    );
    await assert.rejects(prepareEditorProject(workspace), /must be empty/);
    const flags = await installExtensions(root, native);
    await configure(
      join(root, 'profile'),
      join(workspace, 'node_modules/typescript')
    );
    const report = join(root, 'problems.json');
    await runTests({
      ...testHost(native.executable, [workspace, ...flags], false),
      extensionDevelopmentPath: extensionRoot,
      extensionTestsPath: join(import.meta.dirname, 'editor-driver.mjs'),
      extensionTestsEnv: {EDITOR_PROJECT_REPORT: report},
    });
    const result = spawnSync(
      process.execPath,
      [
        join(repository, 'packages/analyzer-cli/dist/bin.js'),
        '--format',
        'list',
        '--debug',
        '--no-color',
        'src/filters.ts',
        'src/results.ts',
      ],
      {cwd: join(workspace, 'apps/search'), encoding: 'utf8'}
    );
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /selected/i);
    assert.match(result.stdout, /attribute-conversion-unavailable/);
    assert.match(result.stdout, /Checked 2 files\. 2 errors\./);
    assert.doesNotMatch(result.stdout, /debug/i);
    const {problems, work, rules} = JSON.parse(await readFile(report, 'utf8'));
    const profile = spawnSync(
      process.execPath,
      [
        join(repository, 'packages/analyzer-cli/dist/bin.js'),
        '--format',
        'list',
        '--no-color',
        'src/a.ts',
        'src/b.ts',
      ],
      {cwd: join(workspace, 'apps/rules'), encoding: 'utf8'}
    );
    assert.equal(profile.status, 1, profile.stdout + profile.stderr);
    assert.equal(rules.length, 4);
    assert.deepEqual(
      profile.stdout
        .split('\n')
        .filter((line) => /  \((?:no-.*)\)$/.test(line))
        .sort(),
      rules.sort()
    );
    assert.equal(problems.length, 2);
    for (const problem of problems) {
      assert.ok(
        result.stdout.includes(problem),
        result.stdout + '\nMissing ' + problem
      );
    }
    return work;
  } finally {
    await rm(root, {force: true, recursive: true, maxRetries: 3});
  }
}

const {members: base, ...small} = await verify(0);
const {members: expanded, ...large} = await verify(250);
assert.equal(expanded - base, 250);
assert.deepEqual(large, small);
console.log(
  'Verified identical work for event, method, API, incomplete and import edits with 250 extra components'
);
