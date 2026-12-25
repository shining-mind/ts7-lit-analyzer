import {relative} from 'node:path';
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

function formatFinding(
  path: string,
  finding: Finding,
  location: Location | undefined,
  options: CliOptions
): string {
  const severity = 'severity' in finding ? finding.severity : 'issue';
  if (options.format === 'markdown') {
    const cells = [
      path,
      location?.span ?? '',
      severity,
      rule(finding),
      finding.message,
    ];
    return `| ${cells.map(markdownCell).join(' | ')} |`;
  }

  const label = options.color
    ? styleText(severity === 'error' ? 'red' : 'yellow', severity)
    : severity;
  const address = location ? `${path}:${location.span}` : path;
  const header = `${address}  ${label}  ${finding.message}  (${rule(finding)})`;
  return options.format === 'code' && location
    ? `${header}\n${location.excerpt}`
    : header;
}

function count(n: number, name: string) {
  return `${n} ${name}${n === 1 ? '' : 's'}`;
}

export async function renderReport(
  report: Report,
  cwd: string,
  options: CliOptions
): Promise<string> {
  const byFile = Map.groupBy(
    [...report.diagnostics, ...report.issues],
    (finding) => finding.fileName ?? ''
  );

  const diagnostics: string[] = [];
  const issues: string[] = [];
  for (const file of [...byFile.keys()].sort()) {
    const findings = byFile.get(file)!;
    const path = file ? relative(cwd, file) : 'Project';
    const locate = findings.some((finding) => finding.range)
      ? await readSource(file)
      : undefined;
    for (const finding of findings.sort(order)) {
      if (
        options.quiet &&
        'severity' in finding &&
        finding.severity === 'warning'
      )
        continue;
      const location = finding.range ? locate?.(finding.range) : undefined;
      const line = formatFinding(path, finding, location, options);
      const section = 'severity' in finding ? diagnostics : issues;
      section.push(line);
    }
  }

  const markdown = options.format === 'markdown';
  function section(rows: string[]) {
    if (markdown) {
      return [
        '| File | Range | Type | Rule or issue | Message |',
        '| --- | --- | --- | --- | --- |',
        ...rows,
      ].join('\n');
    }
    return rows.join(options.format === 'list' ? '\n' : '\n\n');
  }

  const {outcome} = report;
  const blocks: string[] = [];
  if (diagnostics.length) {
    blocks.push(section(diagnostics));
  }

  if (issues.length) {
    blocks.push(
      `${markdown ? '## ' : ''}Incomplete coverage — ${count(outcome.issues, 'issue')}`,
      section(issues)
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
  blocks.push(
    `Checked ${checked}. ${count(outcome.errors, 'error')}.${outcome.warnings ? ' ' + count(outcome.warnings, 'warning') + '.' : ''}`
  );
  const output = blocks.join('\n\n');
  return markdown || !options.color ? stripVTControlCharacters(output) : output;
}
