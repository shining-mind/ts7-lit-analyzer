import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';

const fixtureDirectory = fileURLToPath(
  new URL('fixtures/legacy/', import.meta.url)
);

test('legacy baseline reports an incompatible property binding', () => {
  const result = spawnSync(
    join(fixtureDirectory, 'node_modules/.bin/lit-analyzer'),
    [
      'src/incompatible-type-binding.ts',
      '--strict',
      '--format',
      'list',
      '--noColor',
    ],
    {cwd: fixtureDirectory, encoding: 'utf8'}
  );

  assert.equal(result.status, 1);
  const output = `${result.stdout}${result.stderr}`;
  assert.match(
    output,
    /6:3\s+error\s+Type '"bad"' is not assignable to 'number'/
  );
  assert.match(output, /1 error, 0 warnings/);
  assert.doesNotMatch(output, /4:46/);
});

test('built TS7 CLI reports the core span for the real Lit fixture', async () => {
  const {createRegistrySession, createTemplateAnalysisSession} =
    await import('../packages/analyzer-core/dist/index.js');
  const input = 'src/incompatible-type-binding.ts';
  const file = join(fixtureDirectory, input);
  const registry = await createRegistrySession({
    mode: 'consumer',
    currentDirectory: fixtureDirectory,
    configFileName: join(fixtureDirectory, 'tsconfig.json'),
  });

  try {
    const result =
      await createTemplateAnalysisSession(registry).analyzeFile(file);
    assert.deepEqual(result.issues, []);
    assert.equal(result.diagnostics.length, 1);
    const diagnostic = result.diagnostics[0]!;
    const text = await readFile(file, 'utf8');
    assert.equal(
      text.slice(diagnostic.range.start, diagnostic.range.end),
      'count'
    );
    const lineStart = text.indexOf('  .count=');
    assert.deepEqual(diagnostic.range, {
      start: lineStart + 3,
      end: lineStart + 8,
    });
    const bin = fileURLToPath(
      new URL('../packages/analyzer-cli/dist/bin.js', import.meta.url)
    );
    for (const format of ['code', 'list', 'markdown']) {
      const cli = spawnSync(
        process.execPath,
        [bin, input, '--format', format, '--no-color'],
        {cwd: fixtureDirectory, encoding: 'utf8', timeout: 30000}
      );
      assert.ifError(cli.error);
      assert.equal(cli.status, 1, cli.stderr);
      assert.equal(cli.stderr, '');
      if (format === 'code') {
        assert.match(cli.stdout, /\n  \.count=.*\n   \^{5}\n/);
      }
      assert.ok(cli.stdout.includes(input));
      assert.ok(cli.stdout.includes(diagnostic.source));
      assert.ok(cli.stdout.includes(diagnostic.message));
      assert.match(cli.stdout, /6:4–6:9/);
      assert.doesNotMatch(cli.stdout, /4:\d+/);
      assert.match(cli.stdout, /Checked 1 file\. 1 error/);
    }
  } finally {
    await registry.dispose();
  }
});
