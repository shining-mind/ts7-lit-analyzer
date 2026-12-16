import {dirname} from 'node:path';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
  type AnalysisIssue,
  type AnalyzerDiagnostic,
} from '@ts7-lit-analyzer/analyzer-core';
import {findConfig, selectFiles} from './selection.js';

export interface Report {
  fileCount: number;
  diagnostics: AnalyzerDiagnostic[];
  issues: AnalysisIssue[];
}

export async function analyzeProject(
  cwd: string,
  inputs: string[],
  project?: string
): Promise<Report> {
  const configFileName = findConfig(cwd, project);
  const registry = await createRegistrySession({
    mode: 'consumer',
    eagerness: 'lazy',
    configFileName,
    currentDirectory: dirname(configFileName),
  });

  try {
    const files = await selectFiles(cwd, inputs, registry);
    const session = createTemplateAnalysisSession(registry);
    const report: Report = {
      fileCount: files.length,
      diagnostics: [],
      issues: [],
    };

    const results = await session.analyzeFiles(files);
    for (const result of results) {
      report.diagnostics.push(...result.diagnostics);
      for (const issue of result.issues) {
        report.issues.push({
          ...issue,
          fileName: issue.fileName ?? result.fileName,
        });
      }
    }

    return report;
  } finally {
    await registry.dispose();
  }
}
