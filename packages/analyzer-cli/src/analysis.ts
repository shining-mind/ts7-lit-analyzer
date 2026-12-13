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
    await registry.collectScope(files, {projectSourcesOnly: true});
    const session = createTemplateAnalysisSession(registry);
    const report: Report = {
      fileCount: files.length,
      diagnostics: [],
      issues: [],
    };

    for (const file of files) {
      const result = await session.analyzeFile(file);
      report.diagnostics.push(...result.diagnostics);
      for (const issue of result.issues) {
        report.issues.push({...issue, fileName: issue.fileName ?? file});
      }
    }
    return report;
  } finally {
    await registry.dispose();
  }
}
