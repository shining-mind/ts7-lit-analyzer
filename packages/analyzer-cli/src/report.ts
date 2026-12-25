import {relative, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stripVTControlCharacters, styleText} from 'node:util';
import type {
  AnalysisIssue,
  AnalyzerDiagnostic,
} from '@ts7-lit-analyzer/analyzer-core';
import type {Report} from './analysis.js';
import type {CliOptions} from './command.js';
import {describeFailure} from './outcome.js';
import {readSource, type Location} from './source.js';

type Finding = AnalyzerDiagnostic | AnalysisIssue;

function rule(finding: Finding): string {
  return 'source' in finding ? finding.source : finding.code;
}

function order(a: Finding, b: Finding): number {
  return (
    (a.range?.start ?? -1) - (b.range?.start ?? -1) ||
    (a.range?.end ?? -1) - (b.range?.end ?? -1) ||
    rule(a).localeCompare(rule(b)) ||
    a.message.localeCompare(b.message)
  );
}

function markdownCell(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\|`*_[\]]/g, '\\$&')
    .replace(/\r?\n/g, '<br>');
}

function* shortenedPaths(path: string) {
  if (path.length > 60) {
    const parts = path.split(sep);
    for (let depth = 2; depth < parts.length; depth++) {
      yield '…' + sep + parts.slice(-depth).join(sep);
    }
  }
}

function fileHeadings(paths: string[]) {
  const reserved = new Set(paths);
  const candidates = new Set<string>();
  for (const path of paths) {
    for (const candidate of shortenedPaths(path)) {
      if (candidates.has(candidate)) {
        reserved.add(candidate);
      }

      candidates.add(candidate);
    }
  }

  return (path: string) =>
    shortenedPaths(path).find((candidate) => !reserved.has(candidate)) ?? path;
}

function codeRange(
  location: Location,
  file: string | undefined,
  color: boolean
) {
  let {start} = location;
  if (
    color &&
    file &&
    process.env.TERM_PROGRAM === 'vscode' &&
    process.stdout.isTTY &&
    process.stdout.hasColors()
  ) {
    // VS Code can lose the file heading after a soft wrap or a source excerpt.
    const url = pathToFileURL(file);
    url.hash = start;
    start = `\x1b]8;;${url.href}\x1b\\${start}\x1b]8;;\x1b\\`;
  }

  const range = `${start}–${location.end}`;
  return color ? styleText('dim', range) : range;
}

const codeColors = {
  error: 'red',
  warning: 'yellow',
  incomplete: 'cyan',
} as const;

function formatFinding(
  path: string,
  finding: Finding,
  location: Location | undefined,
  options: CliOptions
): string {
  if (options.format === 'code') {
    const level = 'severity' in finding ? finding.severity : 'incomplete';
    const mark = (text: string) =>
      options.color ? styleText(codeColors[level], text) : text;
    const id = `(${rule(finding)})`;
    const detail = `${mark(level)}  ${finding.message}  ${options.color ? styleText('dim', id) : id}`;
    if (!location) {
      return `  ${detail}`;
    }

    const range = codeRange(location, finding.fileName, options.color);
    return `  ${range}  ${detail}\n${location.excerpt(mark)}`;
  }

  const span = location ? `${location.start}–${location.end}` : '';
  const severity = 'severity' in finding ? finding.severity : 'issue';
  if (options.format === 'markdown') {
    const cells = [path, span, severity, rule(finding), finding.message];
    return `| ${cells.map(markdownCell).join(' | ')} |`;
  }

  const label = options.color
    ? styleText(severity === 'error' ? 'red' : 'yellow', severity)
    : severity;
  const address = location ? `${path}:${span}` : path;
  return `${address}  ${label}  ${finding.message}  (${rule(finding)})`;
}

function count(n: number, name: string) {
  return `${n} ${name}${n === 1 ? '' : 's'}`;
}

function codeTotals(
  {errors, warnings, issues}: Report['outcome'],
  color: boolean
) {
  const problems = count(errors + warnings, 'problem');
  const totals = `${problems} (${count(errors, 'error')}, ${count(warnings, 'warning')})`;
  let summary = totals;
  if (errors || warnings) {
    summary = `✖ ${totals}`;
    if (color) {
      summary = styleText(['bold', errors ? 'red' : 'yellow'], summary);
    }
  } else if (!issues) {
    summary = `✔ ${totals}`;
    if (color) {
      summary = styleText(['bold', 'green'], summary);
    }
  }

  if (issues) {
    const coverage = `${issues} incomplete`;
    summary += ' · ' + (color ? styleText('cyan', coverage) : coverage);
  }

  return summary;
}

export async function renderReport(
  report: Report,
  cwd: string,
  options: CliOptions
): Promise<string> {
  const {outcome} = report;
  const code = options.format === 'code';
  const markdown = options.format === 'markdown';
  const diagnostics = options.quiet
    ? report.diagnostics.filter((item) => item.severity !== 'warning')
    : report.diagnostics;
  const showIssues = !code || options.showIncomplete;
  const byFile = Map.groupBy(
    showIssues ? [...diagnostics, ...report.issues] : diagnostics,
    (finding) => finding.fileName ?? ''
  );

  const files = [...byFile.keys()].sort();
  const paths = files.map((file) => (file ? relative(cwd, file) : 'Project'));
  const heading = code ? fileHeadings(paths) : undefined;
  const diagnosticRows: string[] = [];
  const warningRows: string[] = [];
  const issueRows: string[] = [];
  for (const [index, file] of files.entries()) {
    const findings = byFile.get(file)!.sort(order);
    const path = paths[index]!;
    const locate = findings.some((finding) => finding.range)
      ? await readSource(file)
      : undefined;

    function format(finding: Finding) {
      const location = finding.range ? locate?.(finding.range) : undefined;
      return formatFinding(path, finding, location, options);
    }

    if (heading) {
      const name = heading(path);
      const title = options.color ? styleText('underline', name) : name;
      const groups = Object.groupBy(findings, (finding) =>
        'severity' in finding ? finding.severity : 'issue'
      );

      function addGroup(target: string[], group?: Finding[]) {
        if (group) {
          target.push(title + '\n' + group.map(format).join('\n\n'));
        }
      }

      addGroup(diagnosticRows, groups.error);
      addGroup(warningRows, groups.warning);
      addGroup(issueRows, groups.issue);
    } else {
      for (const finding of findings) {
        const rows = 'severity' in finding ? diagnosticRows : issueRows;
        rows.push(format(finding));
      }
    }
  }

  const blocks: string[] = [];
  function section(rows: string[]) {
    if (markdown) {
      return [
        '| File | Range | Type | Rule or issue | Message |',
        '| --- | --- | --- | --- | --- |',
        ...rows,
      ].join('\n');
    }

    return rows.join(code ? '\n\n' : '\n');
  }

  if (diagnosticRows.length) {
    if (code) {
      blocks.push(options.color ? styleText('red', 'Errors') : 'Errors');
    }

    blocks.push(section(diagnosticRows));
  }

  if (warningRows.length) {
    blocks.push(
      options.color ? styleText('yellow', 'Warnings') : 'Warnings',
      section(warningRows)
    );
  }

  if (outcome.issues && showIssues) {
    const title = code
      ? 'Incomplete coverage'
      : `${markdown ? '## ' : ''}Incomplete coverage — ${count(outcome.issues, 'issue')}`;
    blocks.push(
      code && options.color ? styleText('cyan', title) : title,
      section(issueRows)
    );
  }

  for (const reason of outcome.reasons) {
    if (reason.kind !== 'errors') {
      blocks.push(describeFailure(reason));
    }
  }

  const checked = report.selected
    ? report.fileCount + ' of ' + report.selected + ' files (stopped early)'
    : count(report.fileCount, 'file');
  if (code) {
    const affected = new Set(report.diagnostics.map((item) => item.fileName));
    const filesSummary = `Checked ${checked}. ${count(affected.size, 'affected file')}.`;
    const summary = [codeTotals(outcome, options.color), filesSummary];
    if (outcome.issues && !showIssues) {
      summary.push('Use --show-incomplete for details.');
    }

    blocks.push(summary.join('\n'));
  } else {
    const warnings = outcome.warnings
      ? ' ' + count(outcome.warnings, 'warning') + '.'
      : '';
    blocks.push(
      `Checked ${checked}. ${count(outcome.errors, 'error')}.${warnings}`
    );
  }

  const output = blocks.join('\n\n');
  return markdown || !options.color ? stripVTControlCharacters(output) : output;
}
