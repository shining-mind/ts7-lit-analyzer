import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runTests} from '@vscode/test-electron';
import {checkCatalog} from '../../../../tests/.test-dist/scenarios/catalog.js';
import {
  prepareEditorProject,
  prepareReferenceWorkspace,
} from '../../../../tests/fixtures/editor-acceptance.mjs';
import {
  configure,
  extensionRoot,
  installExtensions,
  nativePreview,
  repository,
  testHost,
} from '../../.test-dist/helpers/native-preview.js';

const native = await nativePreview();

async function verify(scale) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lit-ep-')));
  const source = await mkdtemp(
    join(repository, 'tests/.test-dist', 'catalog-')
  );
  try {
    const workspace = await prepareReferenceWorkspace(
      join(source, 'sample project'),
      {profile: scale}
    );
    await assert.rejects(prepareEditorProject(workspace), /must be empty/);
    const initial = checkCatalog(workspace, 'number');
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
    const {problems, work, rules, catalog} = JSON.parse(
      await readFile(report, 'utf8')
    );
    assert.deepEqual(catalog.initial, initial.problems);
    assert.deepEqual(
      catalog.updated,
      checkCatalog(workspace, 'string').problems
    );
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
    await rm(source, {force: true, recursive: true, maxRetries: 3});
    await rm(root, {force: true, recursive: true, maxRetries: 3});
  }
}

const {members: base, ...small} = await verify('small');
const {members: expanded, ...large} = await verify('standard');
assert.equal(expanded - base, 250);
assert.deepEqual(large, small);
console.log(
  'Verified identical work for event, method, API, incomplete and import edits with 250 extra components'
);
