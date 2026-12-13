import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {copyFile, mkdir, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';

export async function createFixture(root) {
  const repository = resolve(import.meta.dirname, '../../../..');
  const legacy = join(repository, 'tests/fixtures/legacy');
  // Keep the component in a separate referenced project throughout the edit and restart tests.
  await copyFile(join(root, 'counter.ts'), join(root, 'lib/element.ts'));
  await writeFile(
    join(root, 'app.ts'),
    [
      "import {html} from 'lit';",
      "import './lib/element.js';",
      "html`<x-counter .count=${'bad'}></x-counter>`;",
      'html`<x-counter .count=${1}></x-counter>`;',
    ].join('\n')
  );
  await mkdir(join(root, 'src'));
  for (const name of ['counter-element.ts', 'incompatible-type-binding.ts']) {
    await copyFile(join(legacy, 'src', name), join(root, 'src', name));
  }
  await writeFile(
    join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'ESNext',
        module: 'NodeNext',
        types: [],
      },
      include: ['*.ts', 'src/*.ts'],
      exclude: ['counter.ts'],
      references: [{path: './lib'}],
    })
  );
  const cli = spawnSync(
    process.execPath,
    [
      join(repository, 'packages/analyzer-cli/dist/bin.js'),
      '--format',
      'list',
      '--no-color',
      'src/incompatible-type-binding.ts',
    ],
    {cwd: root, encoding: 'utf8'}
  );
  assert.equal(cli.status, 1, cli.stderr);
  await writeFile(join(root, 'cli.txt'), cli.stdout);
  await writeFile(
    join(root, 'base.ts'),
    [
      'export class Base extends HTMLElement {',
      '  /** Value from base. */',
      '  count = 0;',
      '  active = false;',
      '}',
    ].join('\r\n')
  );
  await writeFile(
    join(root, 'child.ts'),
    "import {Base} from './base.js';\nclass Child extends Base {}\ncustomElements.define('x-child',Child);"
  );
  await writeFile(
    join(root, 'mixed.ts'),
    [
      "\ufeffimport {html} from 'lit';",
      "import './child.js';",
      "html`😀<x-child .count=${'bad'} ?active=${'bad'} @bad=${123} title=${42}></x-child>`;",
    ].join('\r\n')
  );
  await writeFile(
    join(root, 'unknown.ts'),
    "import {html} from 'lit';\nhtml`<missing-element .count=${123}></missing-element>`;"
  );
  await writeFile(join(root, 'plain.txt'), 'html`<x-child .count=${true}>`');
  await writeFile(
    join(root, 'partial.ts'),
    [
      "import {html} from 'lit';",
      "import './child.js';",
      'html`<x-child .count=${1}></x-child><x-child .active=${true} .co`;',
    ].join('\n')
  );
}
