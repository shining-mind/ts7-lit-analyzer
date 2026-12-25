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
  expect(summary).toContain('--show-incomplete');
  expect(summary).not.toContain('Unavailable');

  const detailed = await renderReport(report, root, {
    ...options,
    showIncomplete: true,
  });

  expect(detailed).toContain('1:4–1:7');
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
  expect(mixed).toContain('2 problems · 1 affected file');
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
    '  1:4–1:7  First  (bad-value)',
    '  1:4–1:7  Second  (bad-value)',
    '  1:4–1:7  Wrong type  (other)',
  ]);

  expect(diagnostics.map((item) => item.message)).toEqual([
    'Wrong type',
    'Second',
    'First',
  ]);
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
