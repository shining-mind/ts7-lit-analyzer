import type {
  AnalysisIssue,
  RegistryView,
  TemplateAnalysisResult,
} from '@ts7-lit-analyzer/analyzer-core';
import type {CoordinatorLogger} from './logging.js';

interface CoverageGroup {
  signature: string;
  owners: ReadonlySet<string | undefined>;
}

export interface CoverageSummary {
  discovery: ReadonlyMap<string, CoverageGroup>;
  analysis: ReadonlyMap<string, CoverageGroup>;
  verboseSession: symbol | undefined;
}

function evidence(issue: AnalysisIssue, owner = issue.fileName) {
  const {code, fileName, range, moduleSpecifier} = issue;
  return {
    owner,
    detail: {
      code,
      file: fileName ?? owner,
      range: range && {start: range.start, end: range.end},
      moduleSpecifier:
        code === 'unresolved-module' ? moduleSpecifier : undefined,
    },
  };
}

export function reportCoverage(
  logger: CoordinatorLogger,
  projectKey: string,
  previous: CoverageSummary | undefined,
  view: Pick<RegistryView, 'issues' | 'observedImporters'>,
  results: readonly Pick<TemplateAnalysisResult, 'issues' | 'fileName'>[]
): CoverageSummary {
  const {verboseSession} = logger;

  function report(
    source: 'discovery' | 'analysis',
    issues: ReturnType<typeof evidence>[]
  ) {
    const before = previous?.[source];
    const current = new Map<string, CoverageGroup>();
    const event = `${source}.incomplete`;

    for (const [code, group] of Map.groupBy(
      issues,
      (issue) => issue.detail.code
    )) {
      const signature = group
        .map(({detail}) => JSON.stringify(detail))
        .sort()
        .join('\n');
      current.set(code, {
        signature,
        owners: new Set(group.map(({owner}) => owner)),
      });
      const changed = before?.get(code)?.signature !== signature;
      if (changed) {
        logger.normal(event, {projectKey, code, count: group.length});
      }

      if (
        verboseSession &&
        (changed || verboseSession !== previous?.verboseSession)
      ) {
        logger.verbose(`${event}.details`, {
          projectKey,
          code,
          issues: group.map(({detail}) => detail),
        });
      }
    }

    let observed: Set<string> | undefined;
    for (const [code, group] of before ?? []) {
      if (!current.has(code)) {
        // A disappearing group can mean its owners left the checked scope.
        observed ??= new Set(
          source === 'discovery'
            ? view.observedImporters
            : results.map((result) => result.fileName)
        );

        if (group.owners.isSubsetOf(observed)) {
          logger.normal(event, {projectKey, code, count: 0, recovered: true});
        }
      }
    }

    return current;
  }

  return {
    discovery: report(
      'discovery',
      view.issues.map((issue) => evidence(issue))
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
