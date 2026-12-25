import {pathToFileURL} from 'node:url';
import {stripVTControlCharacters} from 'node:util';
import {expect, test, vi, type TestContext} from 'vitest';
import {createTestProject} from '../../../tests/project-builder.js';
import type {Report} from './analysis.js';
import {evaluatePolicy} from './outcome.js';
import {renderReport} from './report.js';
import * as source from './source.js';

function example({onTestFinished}: TestContext) {
  const {root, write} = createTestProject(onTestFinished);
  const fileName = write('card.ts', '\t🙂bad\r\n\tslot');
  const range = {start: 3, end: 6};
  const error = {
    fileName,
    range,
    source: 'bad-value',
    message: 'Wrong type',
    severity: 'error',
  } as const;

  const warning = {
    ...error,
    range: {start: 9, end: 13},
    severity: 'warning',
    source: 'unknown-slot',
    message: 'Unknown slot',
  } as const;

  const issue = {fileName, code: 'missing', message: 'Unavailable'};
  const reads = vi.spyOn(source, 'readSource');
  return {root, write, error, warning, issue, reads};
}

for (const format of ['code', 'list', 'markdown'] as const) {
  test(`quiet ${format} skips the source of a hidden warning`, async (t) => {
    const {root, warning, issue, reads} = example(t);
    const report: Report = {
      fileCount: 1,
      diagnostics: [warning],
      issues: [],
      outcome: evaluatePolicy(
        {errors: 0, warnings: 1, issues: 0},
        {maxWarnings: 0}
      ),
    };

    const options = {
      format,
      color: false,
      quiet: true,
      showIncomplete: true,
    } as const;

    const output = await renderReport(report, root, options);
    expect(output).toContain('1 warning');
    expect(output).toContain('--max-warnings 0');
    expect(output).not.toContain('unknown-slot');
    expect(reads).not.toHaveBeenCalled();

    const withIssue = await renderReport(
      {
        ...report,
        issues: [issue],
        outcome: {...report.outcome, issues: 1},
      },
      root,
      options
    );

    expect(withIssue).toContain('missing');
    expect(withIssue).toContain('Unavailable');
    expect(withIssue).not.toMatch(/\d+:\d+/);
    expect(reads).not.toHaveBeenCalled();
  });

  test(`${format} reads a visible error once alongside hidden warnings`, async (t) => {
    const {root, warning, error, reads} = example(t);
    const output = await renderReport(
      {
        fileCount: 1,
        diagnostics: [warning, error],
        issues: [],
        outcome: evaluatePolicy({errors: 1, warnings: 1, issues: 0}, {}),
      },
      root,
      {format, color: false, quiet: true}
    );

    expect(reads).toHaveBeenCalledExactlyOnceWith(error.fileName);
    expect(output).toContain('1:4–1:7');
    expect(output).not.toContain('unknown-slot');
    if (format === 'code') {
      expect(output).toContain('\t🙂⟦bad⟧');
    }
  });
}

test('coverage reads a source only for requested ranges, sharing it across sections', async (t) => {
  const {root, error, warning, issue, reads} = example(t);
  const report: Report = {
    fileCount: 1,
    diagnostics: [],
    issues: [{...issue, range: error.range}],
    outcome: evaluatePolicy({errors: 0, warnings: 0, issues: 1}, {}),
  };

  const options = {format: 'code', color: false} as const;
  const summary = await renderReport(report, root, options);
  expect(reads).not.toHaveBeenCalled();
  expect(summary).toBe(
    '0 problems (0 errors, 0 warnings) · 1 incomplete\n' +
      'Checked 1 file. 0 affected files.\n' +
      'Use --show-incomplete for details.'
  );

  const detailed = await renderReport(report, root, {
    ...options,
    showIncomplete: true,
  });

  expect(detailed).toContain('Incomplete coverage\n\ncard.ts\n  1:4–1:7');
  expect(detailed).not.toContain('--show-incomplete');
  expect(detailed.match(/1 incomplete/g)).toHaveLength(1);
  expect(detailed).toContain('Unavailable  (missing)');
  expect(reads).toHaveBeenCalledExactlyOnceWith(issue.fileName);
  reads.mockClear();

  const mixed = await renderReport(
    {
      ...report,
      diagnostics: [warning, error],
      outcome: evaluatePolicy({errors: 1, warnings: 1, issues: 1}, {}),
    },
    root,
    {...options, showIncomplete: true}
  );

  expect(reads).toHaveBeenCalledExactlyOnceWith(issue.fileName);
  expect(mixed).toContain(
    '✖ 2 problems (1 error, 1 warning) · 1 incomplete\nChecked 1 file. 1 affected file.'
  );
  expect(mixed).toContain('2:2–2:6');
  expect(mixed).toContain('\tslot\n\t^^^^');
  expect(mixed.match(/^card\.ts$/gm)).toHaveLength(3);
});

test('list and Markdown preserve mixed reports with and without quiet mode', async (t) => {
  const {root, error, warning, issue} = example(t);
  const report: Report = {
    fileCount: 1,
    diagnostics: [warning, error],
    issues: [issue],
    outcome: evaluatePolicy({errors: 1, warnings: 1, issues: 1}, {}),
  };

  const summary = 'Checked 1 file. 1 error. 1 warning.';
  const header =
    '| File | Range | Type | Rule or issue | Message |\n| --- | --- | --- | --- | --- |';

  for (const flags of [{}, {quiet: true}] as const) {
    const list = await renderReport(report, root, {
      format: 'list',
      ...flags,
      color: false,
    });

    expect(list).toBe(
      [
        'card.ts:1:4–1:7  error  Wrong type  (bad-value)',
        ...(flags.quiet
          ? []
          : ['card.ts:2:2–2:6  warning  Unknown slot  (unknown-slot)']),
        '',
        'Incomplete coverage — 1 issue',
        '',
        'card.ts  issue  Unavailable  (missing)',
        '',
        summary,
      ].join('\n')
    );

    const markdown = await renderReport(report, root, {
      format: 'markdown',
      ...flags,
      color: false,
    });

    expect(markdown).toBe(
      [
        header,
        '| card.ts | 1:4–1:7 | error | bad-value | Wrong type |',
        ...(flags.quiet
          ? []
          : ['| card.ts | 2:2–2:6 | warning | unknown-slot | Unknown slot |']),
        '',
        '## Incomplete coverage — 1 issue',
        '',
        header,
        '| card.ts |  | issue | missing | Unavailable |',
        '',
        summary,
      ].join('\n')
    );
  }
});

test('code orders tied ranges by rule and message without reordering input', async (t) => {
  const {root, error} = example(t);
  const diagnostics = [
    {...error, source: 'other'},
    {...error, message: 'Second'},
    {...error, message: 'First'},
  ];

  const output = await renderReport(
    {
      fileCount: 1,
      diagnostics,
      issues: [],
      outcome: evaluatePolicy({errors: 3, warnings: 0, issues: 0}, {}),
    },
    root,
    {format: 'code', color: false}
  );

  expect(output.match(/^  1:4–1:7.*$/gm)).toEqual([
    '  1:4–1:7  error  First  (bad-value)',
    '  1:4–1:7  error  Second  (bad-value)',
    '  1:4–1:7  error  Wrong type  (other)',
  ]);

  expect(diagnostics.map((item) => item.message)).toEqual([
    'Wrong type',
    'Second',
    'First',
  ]);
});

test('VS Code links each range start across excerpts and shortened file headings', async (t) => {
  const {root, write, error, issue} = example(t);
  const fileName = write(
    'long-directory/'.repeat(5) + 'views/a #50%.ts',
    '🙂bad\nnext'
  );
  const report: Report = {
    fileCount: 1,
    diagnostics: [
      {...error, fileName, range: {start: 2, end: 5}},
      {...error, fileName, range: {start: 6, end: 10}},
    ],
    issues: [
      {...issue, fileName},
      {...issue, fileName, range: {start: 7, end: 9}},
    ],
    outcome: evaluatePolicy({errors: 2, warnings: 0, issues: 2}, {}),
  };
  const options = {format: 'code', color: true, showIncomplete: true} as const;
  const terminal = Object.create(process.stdout, {
    isTTY: {value: true},
    hasColors: {value: () => true},
  });
  vi.spyOn(process, 'stdout', 'get').mockReturnValue(terminal);
  vi.stubEnv('TERM_PROGRAM', 'vscode');
  vi.stubEnv('FORCE_COLOR', '1');
  vi.stubEnv('NO_COLOR', undefined);
  t.onTestFinished(() => {
    vi.unstubAllEnvs();
  });

  const output = await renderReport(report, root, options);
  const url = pathToFileURL(fileName).href;
  expect(output).toContain('🙂\x1b[31m⟦\x1b[39mbad\x1b[31m⟧\x1b[39m');
  const escape = '\x1b]8;;';
  expect(output.split(escape)).toHaveLength(7);
  for (const start of ['1:3', '2:1', '2:2']) {
    expect(output).toContain(
      `${escape}${url}#${start}\x1b\\${start}${escape}\x1b\\`
    );
  }

  const plain = await renderReport(report, root, {...options, color: false});
  expect(plain).toContain('…/views/a #50%.ts');
  expect(plain).toContain('1:3–1:6  error  Wrong type');
  expect(plain).toContain('2:2–2:4  incomplete  Unavailable');
  expect(stripVTControlCharacters(output)).toBe(plain);
  expect(plain).not.toContain('\x1b');

  for (const format of ['list', 'markdown'] as const) {
    expect(
      await renderReport(report, root, {...options, format})
    ).not.toContain('\x1b]8;');
  }

  vi.stubEnv('TERM_PROGRAM', 'other');
  expect(await renderReport(report, root, options)).not.toContain('\x1b]8;');
});

test('code colors warning-only, clean and incomplete totals independently', async (t) => {
  const {root, warning, issue} = example(t);
  vi.stubEnv('FORCE_COLOR', '1');
  vi.stubEnv('NO_COLOR', undefined);
  t.onTestFinished(() => {
    vi.unstubAllEnvs();
  });

  async function summary(warnings: number, issues: number) {
    return renderReport(
      {
        fileCount: 1,
        diagnostics: Array.from({length: warnings}, () => warning),
        issues: issues ? [issue] : [],
        outcome: evaluatePolicy({errors: 0, warnings, issues}, {}),
      },
      root,
      {format: 'code', color: true, quiet: true}
    );
  }

  expect(await summary(113, 0)).toContain(
    '\x1b[1m\x1b[33m✖ 113 problems (0 errors, 113 warnings)\x1b[39m\x1b[22m'
  );
  const clean = await summary(0, 0);
  expect(clean).toContain('\x1b[32m✔ 0 problems');
  expect(clean).not.toContain('--show-incomplete');
  const gap = await summary(0, 1);
  expect(gap).toContain(
    '0 problems (0 errors, 0 warnings) · \x1b[36m1 incomplete'
  );
  expect(gap).not.toContain('✔');
});

test('long duplicate suffixes stay distinct across severities and short paths', async (t) => {
  const {root, write, error, warning} = example(t);
  const prefix = 'projects/' + 'long-directory/'.repeat(5);
  const a = write(prefix + 'one/shared/card.ts', 'abcdef');
  const b = write(prefix + 'two/shared/card.ts', 'abcdef');
  const short = write('shared/card.ts', 'abcdef');
  const output = await renderReport(
    {
      fileCount: 3,
      diagnostics: [
        {...error, fileName: b},
        {...warning, range: error.range, fileName: a},
        {...error, fileName: short},
      ],
      issues: [],
      outcome: evaluatePolicy({errors: 2, warnings: 1, issues: 0}, {}),
    },
    root,
    {format: 'code', color: false}
  );

  expect(output.match(/^.*card\.ts$/gm)).toEqual([
    '…/two/shared/card.ts',
    'shared/card.ts',
    '…/one/shared/card.ts',
  ]);
});
