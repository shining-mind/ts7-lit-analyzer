import type {
  AnalysisIssue,
  TemplateAnalysisResult,
} from '@ts7-lit-analyzer/analyzer-core';
import type {CoordinatorLogger} from './logging.js';

export interface CoverageSummary {
  discovery: ReadonlyMap<string, string>;
  analysis: ReadonlyMap<string, string>;
  verboseSession: symbol | undefined;
}

function evidence(issue: AnalysisIssue, fallbackFile?: string) {
  const {code, fileName, range, moduleSpecifier} = issue;
  return {
    code,
    file: fileName ?? fallbackFile,
    range: range && {start: range.start, end: range.end},
    moduleSpecifier: code === 'unresolved-module' ? moduleSpecifier : undefined,
  };
}

export function reportCoverage(
  logger: CoordinatorLogger,
  projectKey: string,
  previous: CoverageSummary | undefined,
  discovery: readonly AnalysisIssue[],
  results: readonly Pick<TemplateAnalysisResult, 'issues' | 'fileName'>[]
): CoverageSummary {
  const {verboseSession} = logger;

  function report(
    source: 'discovery' | 'analysis',
    issues: ReturnType<typeof evidence>[]
  ) {
    const before = previous?.[source];
    const current = new Map<string, string>();
    const event = `${source}.incomplete`;

    for (const [code, group] of Map.groupBy(issues, (issue) => issue.code)) {
      const signature = group
        .map((item) => JSON.stringify(item))
        .sort()
        .join('\n');
      current.set(code, signature);
      const changed = before?.get(code) !== signature;
      if (changed) {
        logger.normal(event, {projectKey, code, count: group.length});
      }

      if (
        verboseSession &&
        (changed || verboseSession !== previous?.verboseSession)
      ) {
        logger.verbose(`${event}.details`, {projectKey, code, issues: group});
      }
    }

    for (const code of before?.keys() ?? []) {
      if (!current.has(code)) {
        logger.normal(event, {projectKey, code, count: 0, recovered: true});
      }
    }

    return current;
  }

  return {
    discovery: report(
      'discovery',
      discovery.map((issue) => evidence(issue))
    ),
    analysis: report(
      'analysis',
      results.flatMap((result) =>
        result.issues.map((issue) => evidence(issue, result.fileName))
      )
    ),
    verboseSession,
  };
}
