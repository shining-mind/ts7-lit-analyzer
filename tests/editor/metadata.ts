// Build an isolated dependency and observe the current declaration-only path.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp, realpath, readFile, writeFile, rm} from 'node:fs/promises';
import {fixture, base, separateBase} from '../helpers/declaration-metadata.js';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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

const matrix = process.argv.includes('--matrix');
const built = matrix || process.argv.includes('--built');

async function prepare(root: string, documented: boolean) {
  const app = await fixture(root, {
    installed: process.argv.includes('--installed'),
    runtime: built,
    manifest: matrix,
    count: matrix ? 2 : 1,
    baseSource: documented
      ? base.replace(
          '  @property({type:',
          '  /** @attr appearance - Choose the style. */\n  @property({type:'
        )
      : base,
  });
  if (process.argv.includes('--installed')) await rm(join(app, 'package.json'));
  if (matrix && !documented) {
    await separateBase(join(root, 'library'), join(root, 'node_modules'));
  }
  if (matrix) {
    for (const file of ['view.ts', 'view1.ts']) {
      const path = join(app, file);
      await writeFile(
        path,
        (await readFile(path, 'utf8')).replace(
          '`;',
          '<x-direct variant-name="wide"></x-direct><x-direct ></x-direct>`;'
        )
      );
    }
  }
  const cli = spawnSync(
    process.execPath,
    [
      join(repository, 'packages/analyzer-cli/dist/bin.js'),
      '--format',
      'list',
      '--no-color',
      'view.ts',
    ],
    {cwd: app, encoding: 'utf8'}
  );
  console.log(cli.stdout);
  assert.equal(cli.status, 1, cli.stderr);
  assert.equal(
    cli.stdout.match(/\(no-incompatible-type-binding\)/g)?.length,
    4
  );
  assert.match(cli.stdout, /Checked 1 file. 4 errors/);
  return {app, documented, report: cli.stdout};
}

const root = await realpath(await mkdtemp(join(tmpdir(), 'lit-metadata-')));
try {
  const documented = process.argv.includes('--documented');
  const projects = [await prepare(join(root, 'first'), documented)];
  let workspace = projects[0].app;
  if (process.argv.includes('--pair')) {
    assert.ok(matrix, 'Pairing requires the metadata matrix');
    projects.push(await prepare(join(root, 'second'), !documented));
    workspace = join(root, 'metadata.code-workspace');
    await writeFile(
      workspace,
      JSON.stringify({
        folders: projects.map(({app, documented}) => ({
          name: documented ? 'documented' : 'separate-base',
          path: app,
        })),
      })
    );
  }
  const native = await nativePreview();
  const flags = await installExtensions(root, native);
  await configure(
    join(root, 'profile'),
    join(repository, 'node_modules/typescript')
  );
  await runSourceTests({
    ...testHost(native.executable, [workspace, ...flags], false),
    extensionTestsEnv: {
      METADATA_BUILT: built ? '1' : '0',
      METADATA_MATRIX: matrix ? '1' : '0',
      METADATA_PROJECTS: JSON.stringify(projects),
    },
    extensionDevelopmentPath: extensionRoot,
    extensionTestsPath: join(import.meta.dirname, 'metadata-driver.ts'),
  });
} finally {
  await releaseDesktopRoot(root);
}
