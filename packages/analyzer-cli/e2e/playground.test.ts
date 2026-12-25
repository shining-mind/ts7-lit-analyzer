import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {join, resolve} from 'node:path';
import {text} from 'node:stream/consumers';
import {test} from 'vitest';

const repository = resolve(import.meta.dirname, '../../..');
const cli = join(repository, 'packages/analyzer-cli/dist/bin.js');
const playground = join(repository, 'tests/fixtures/reference/apps/playground');

test('a closed stdout pipe takes precedence over a failed check', async () => {
  const child = spawn(process.execPath, [cli, 'src/main.ts'], {
    cwd: playground,
    timeout: 30000,
  });
  const closed = once(child, 'close');
  const errors = text(child.stderr);
  child.stdout.destroy();

  const [status] = await closed;
  const stderr = await errors;
  assert.equal(status, 2, stderr);
  assert.match(stderr, /stdout.*(?:EPIPE|broken pipe|ECONNRESET)/i);
  assert.doesNotMatch(stderr, /Checked|Unhandled 'error'/);
});

function exampleOutput(file: string, status = 1, flags = ['--strict']) {
  const result = spawnSync(
    process.execPath,
    [
      cli,
      '--project',
      'examples/tsconfig.json',
      ...flags,
      '--format',
      'list',
      '--no-color',
      'examples/' + file,
    ],
    {cwd: playground, encoding: 'utf8', timeout: 30000}
  );
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stderr);
  assert.equal(result.stderr, '');
  return result.stdout.trimEnd();
}

test('the Playground strict profile reports its exact findings and coverage gaps', () => {
  assert.equal(
    exampleOutput('cases.ts'),
    [
      "examples/cases.ts:37:19–37:25  error  Type '42' is not assignable to '[number, number]'.  (no-incompatible-type-binding)",
      "examples/cases.ts:38:19–38:26  warning  Unknown slot 'missing'.  (no-unknown-slot)",
      "examples/cases.ts:40:11–40:19  warning  Unknown property 'readonly' on <input>.  (no-unknown-property)",
      "examples/cases.ts:40:29–40:40  error  Boolean binding 'data-active' targets a non-boolean attribute.  (no-invalid-boolean-binding)",
      "examples/cases.ts:41:8–41:15  warning  Unknown attribute 'viewbox' on <svg>.  (no-unknown-attribute)",
      "examples/cases.ts:41:36–41:47  warning  Unknown attribute 'unknown-svg' on <circle>.  (no-unknown-attribute)",
      'examples/cases.ts:42:4–42:18  warning  Unknown HTML element <unknown-sample>.  (no-unknown-tag-name)',
      "examples/cases.ts:45:7–45:17  error  Unknown property: 'typo-style'  (no-invalid-css)",
      "examples/cases.ts:53:5–53:18  error  Unknown property: 'typo-property'  (no-invalid-css)",
      '',
      'Incomplete coverage — 2 issues',
      '',
      "examples/cases.ts:37:33–37:39  issue  Cannot establish property semantics for 'locked'.  (binding-type-unavailable)",
      "examples/cases.ts:40:11–40:19  issue  Cannot establish property semantics for 'readonly'.  (unknown-template-member)",
      '',
      'Checked 1 file. 4 errors. 5 warnings.',
    ].join('\n')
  );
});

test('the Array converter accepts both tuple forms and rejects a number', () => {
  const panel = 'tuple-properties.ts';
  const finding = (severity: string) =>
    `examples/${panel}:10:20–10:25  ${severity}  The Array converter does not match 'bad'.  (no-incompatible-property-type)`;

  assert.equal(
    exampleOutput(panel, 0, ['--no-strict']),
    finding('warning') + '\n\nChecked 1 file. 0 errors. 1 warning.'
  );

  assert.equal(
    exampleOutput(panel),
    finding('error') + '\n\nChecked 1 file. 1 error.'
  );

  assert.equal(
    exampleOutput(panel, 0, ['--rules.no-incompatible-property-type', 'off']),
    'Checked 1 file. 0 errors.'
  );
});

test('both profiles accept Function and flag only the numeric listener', () => {
  const file = 'listeners.ts';
  const expected = [
    "examples/listeners.ts:11:17–11:22  error  Event listener type '42' is not callable and has no callable handleEvent.  (no-noncallable-event-binding)",
    '',
    'Checked 1 file. 1 error.',
  ].join('\n');

  assert.equal(exampleOutput(file, 1, ['--no-strict']), expected);
  assert.equal(exampleOutput(file), expected);
  assert.equal(
    exampleOutput(file, 0, ['--rules.no-noncallable-event-binding', 'off']),
    'Checked 1 file. 0 errors.'
  );
});

test('inline decorator options recognize aka and preserve the label type', () => {
  const output = exampleOutput('property-options.ts');
  assert.match(
    output,
    /24:4–24:9  error  Type '123' is not assignable to 'string'/
  );
  assert.match(
    output,
    /25:3–25:7  warning  Unknown attribute 'typo' on <inline-options>/
  );
  assert.doesNotMatch(output, /property-options.ts:23:/);
});

test.skip('FIXME #99: constant decorator options preserve the alias, typo warning and label type', () => {
  const output = exampleOutput('property-options.ts');
  assert.match(
    output,
    /19:4–19:9  error  Type '123' is not assignable to 'string'/
  );
  assert.doesNotMatch(output, /property-options.ts:18:/);
  assert.match(
    output,
    /20:3–20:7  warning  Unknown attribute 'typo' on <referenced-options>/
  );
  assert.doesNotMatch(output, /Incomplete coverage/);
});

test('property writes use setter and registered field types and reproduce #105', () => {
  const output = exampleOutput('bindings.ts');
  const expected = [
    ['26:21–26:30', 'string[]', '("back" | "menu")[]'],
    ['27:21–27:30', 'string[]', '("back" | "menu")[]'],
    ['33:18–33:26', 'false', 'string | number'],
    ['38:18–38:23', 'number[]', 'string[]'],
    ['38:32–38:40', '() => number[]', '() => string[]'],
    ['40:18–40:27', 'number[]', 'string[]'],
  ];
  assert.deepEqual(output.split(/\r?\n/), [
    ...expected.map(
      ([range, source, target]) =>
        `examples/bindings.ts:${range}  error  Type '${source}' is not assignable to '${target}'.  (no-incompatible-type-binding)`
    ),
    '',
    'Checked 1 file. 6 errors.',
  ]);
});

test('code summarizes Playground coverage until details are requested', () => {
  const args = [
    cli,
    '--project',
    'examples/tsconfig.json',
    '--strict',
    '--no-color',
    'examples/directives.ts',
  ];
  for (const flags of [
    [],
    ['--fail-on-incomplete', '--quiet', '--fail-fast'],
  ]) {
    const options = {
      cwd: playground,
      encoding: 'utf8',
      timeout: 30000,
    } as const;
    const summary = spawnSync(process.execPath, [...args, ...flags], options);
    assert.ifError(summary.error);
    assert.equal(summary.status, flags.length ? 1 : 0, summary.stderr);
    assert.equal(summary.stderr, '');
    assert.doesNotMatch(summary.stdout, /Incomplete coverage —/);
    assert.ok(summary.stdout.endsWith('Use --show-incomplete for details.\n'));
    assert.match(
      summary.stdout,
      /0 problems \(0 errors, 0 warnings\) · 3 incomplete\nChecked 1 file\. 0 affected files\./
    );
    assert.doesNotMatch(
      summary.stdout,
      /binding-type-unavailable|unsupported-lit-binding-value/
    );

    const details = spawnSync(
      process.execPath,
      [...args, ...flags, '--show-incomplete'],
      options
    );
    assert.ifError(details.error);
    assert.equal(details.status, summary.status);
    assert.equal(details.stderr, '');
    assert.match(details.stdout, /16:14–16:22.*unsupported-lit-binding-value/);
    assert.match(details.stdout, /17:14–17:29.*binding-type-unavailable/);
    assert.match(details.stdout, /19:35–19:50.*binding-type-unavailable/);
  }
});

test('opaque directives report coverage separately from diagnostics (#109)', () => {
  const output = exampleOutput('directives.ts', 0);
  assert.match(output, /Incomplete coverage — 3 issues/);
  assert.match(
    output,
    /16:14–16:22  issue  .*\(unsupported-lit-binding-value\)/
  );
  assert.match(output, /17:14–17:29  issue  .*\(binding-type-unavailable\)/);
  assert.match(output, /19:35–19:50  issue  .*\(binding-type-unavailable\)/);
  assert.match(output, /Checked 1 file\. 0 errors\.$/);
});
