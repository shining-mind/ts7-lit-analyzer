import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp, readFile, realpath, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkCatalog} from '../scenarios/catalog.js';
import {prepareEditorProject} from '../helpers/editor-acceptance.js';
import {
  configure,
  extensionRoot,
  installExtensions,
  runSourceTests,
  nativePreview,
  releaseDesktopRoot,
  repository,
  testHost,
} from '../../packages/vscode-extension/test/helpers/native-preview.js';

const native = await nativePreview();

type Counts = Record<string, number>;
interface EditorReport {
  problems: string[];
  rules: {profiles: {config: string; lines: string[]}[]; invalidEvent: string};
  catalog: {initial: string[]; updated: string[]};
  work: {
    members: number;
    method: Counts;
    api: Counts;
    broken: Counts;
    listener: Counts;
    imports: Record<'existing' | 'added' | 'missing', Counts>;
  };
}

async function verify(scale: number) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lit-ep-')));
  try {
    const workspace = await prepareEditorProject(
      join(root, 'sample project'),
      scale
    );
    await assert.rejects(prepareEditorProject(workspace), /must be empty/);
    const initial = checkCatalog(workspace, 'number');
    const flags = await installExtensions(root, native);
    await configure(
      join(root, 'profile'),
      join(workspace, 'node_modules/typescript')
    );
    const report = join(root, 'problems.json');
    await runSourceTests({
      ...testHost(native.executable, [workspace, ...flags], false),
      extensionDevelopmentPath: extensionRoot,
      extensionTestsPath: join(import.meta.dirname, 'editor-driver.ts'),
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
      {cwd: join(workspace, 'apps/playground/search'), encoding: 'utf8'}
    );
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /selected/i);
    assert.match(result.stdout, /attribute-conversion-unavailable/);
    assert.match(result.stdout, /Checked 2 files\. 2 errors\./);
    assert.doesNotMatch(result.stdout, /debug/i);
    const {problems, work, rules, catalog}: EditorReport = JSON.parse(
      await readFile(report, 'utf8')
    );
    assert.deepEqual(catalog.initial, initial.problems);
    assert.deepEqual(
      catalog.updated,
      checkCatalog(workspace, 'string').problems
    );

    const parent = join(workspace, 'node_modules/@demo/rules/checks.json');
    const original = await readFile(parent, 'utf8');
    const runProfile = (...flags: string[]) =>
      spawnSync(
        process.execPath,
        [
          join(repository, 'packages/analyzer-cli/dist/bin.js'),
          '--format',
          'list',
          '--no-color',
          'src/apply-button.ts',
          'src/reset-button.ts',
          ...flags,
        ],
        {cwd: join(workspace, 'apps/playground/rules'), encoding: 'utf8'}
      );

    assert.equal(rules.profiles.length, 11);
    assert.equal(rules.profiles[0].lines.length, 4);
    try {
      for (const {config, lines} of rules.profiles) {
        await writeFile(parent, config);
        const profile = runProfile();
        assert.ifError(profile.error);
        assert.equal(profile.status, 1, profile.stdout + profile.stderr);
        assert.equal(profile.stderr, '');
        assert.deepEqual(
          profile.stdout
            .split('\n')
            .filter((line) => /  \((?:no-.*)\)$/.test(line))
            .sort(),
          lines.sort(),
          config
        );
      }

      await writeFile(parent, rules.invalidEvent);
      for (const flags of [[], ['--rules.no-unknown-event', '2']]) {
        const invalid = runProfile(...flags);
        assert.ifError(invalid.error);
        assert.equal(invalid.status, 2, invalid.stdout + invalid.stderr);
        assert.equal(invalid.stdout, '');
        assert.match(
          invalid.stderr,
          /checks\.json.*Invalid level for rules\.no-unknown-event: "2"/
        );
      }
    } finally {
      await writeFile(parent, original);
    }

    assert.equal(problems.length, 2);
    for (const problem of problems) {
      assert.ok(
        result.stdout.includes(problem),
        result.stdout + '\nMissing ' + problem
      );
    }
    return work;
  } finally {
    await releaseDesktopRoot(root);
  }
}

const {members: base, ...small} = await verify(0);
const {members: expanded, ...large} = await verify(250);
assert.equal(expanded - base, 250);
assert.deepEqual(large, small);
console.log(
  'Verified identical work for event, method, API, incomplete and import edits with 250 extra components'
);
