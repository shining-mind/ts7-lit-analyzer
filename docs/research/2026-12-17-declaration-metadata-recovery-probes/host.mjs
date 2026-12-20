// Build an isolated dependency and observe the current declaration-only path.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {
  fixture,
  base,
  separateBase,
} from '../../../tests/fixtures/declaration-metadata.mjs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {
  configure,
  extensionRoot,
  installExtensions,
  nativePreview,
  testHost,
} from '../../../packages/vscode-extension/.test-dist/helpers/native-preview.js';

const {runTests} = createRequire(join(extensionRoot, 'package.json'))(
  '@vscode/test-electron'
);
const root = await mkdtemp(join(tmpdir(), 'lit-metadata-'));
try {
  const matrix = process.argv.includes('--matrix');
  const documented = process.argv.includes('--documented');
  const built = matrix || process.argv.includes('--built');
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
      resolve('packages/analyzer-cli/dist/bin.js'),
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
  const native = await nativePreview();
  const flags = await installExtensions(root, native);
  await configure(join(root, 'profile'), resolve('node_modules/typescript'));
  await runTests({
    ...testHost(native.executable, [app, ...flags], false),
    extensionTestsEnv: {
      METADATA_BUILT: built ? '1' : '0',
      METADATA_MATRIX: matrix ? '1' : '0',
      METADATA_DOC: documented ? '1' : '0',
      METADATA_REPORT: cli.stdout,
    },
    extensionDevelopmentPath: extensionRoot,
    extensionTestsPath: join(import.meta.dirname, 'host-driver.mjs'),
  });
} finally {
  await rm(root, {recursive: true, force: true});
}
