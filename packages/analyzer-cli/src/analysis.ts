import {dirname} from 'node:path';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
  type AnalysisIssue,
  type AnalyzerDiagnostic,
} from '@ts7-lit-analyzer/analyzer-core';
import type {CliOptions} from './command.js';
import {configure, type Configuration} from './options.js';
import {findConfig, selectFiles} from './selection.js';

export interface Report {
  fileCount: number;
  selected?: number;
  failures?: string[];
  diagnostics: AnalyzerDiagnostic[];
  issues: AnalysisIssue[];
}

export async function analyzeProject(
  cwd: string,
  inputs: string[],
  project?: string
): Promise<Report> {
  const flags: CliOptions = {format: 'code', color: true};
  return analyzeSelection(
    cwd,
    inputs,
    configure(findConfig(cwd, project), flags),
    flags
  );
}

export async function analyzeSelection(
  cwd: string,
  inputs: string[],
  config: Configuration,
  flags: CliOptions
): Promise<Report> {
  const {project: configFileName, options, log} = config;
  const start = performance.now();
  const registry = await createRegistrySession({
    mode: 'consumer',
    eagerness: 'lazy',
    configFileName,
    currentDirectory: dirname(configFileName),
  });

  try {
    const files = await selectFiles(cwd, inputs, registry);
    if (config.inputs) for (const file of files) config.inputs.protect(file);
    const ready = performance.now();
    log('debug', 'Selected ' + files.length + ' files');
    log(
      'verbose',
      'Project and selection ' + (ready - start).toFixed(1) + ' ms'
    );
    const session = createTemplateAnalysisSession(registry, options);
    const report: Report = {fileCount: 0, diagnostics: [], issues: []};
    const limit = flags.maxWarnings ?? -1;
    let warnings = 0;
    let errors = 0;
    const batches = flags.failFast ? files.map((file) => [file]) : [files];
    if (flags.failFast)
      await registry.collectScope(files, {projectSourcesOnly: true});
    for (const batch of batches) {
      const results = await session.analyzeFiles(batch);
      for (const result of results) {
        log('verbose', 'Checked ' + result.fileName);
        report.fileCount++;
        for (const diagnostic of result.diagnostics) {
          if (diagnostic.severity === 'error') errors++;
          else warnings++;
          report.diagnostics.push(diagnostic);
        }
        for (const issue of result.issues) {
          report.issues.push({
            ...issue,
            fileName: issue.fileName ?? result.fileName,
          });
        }
      }
      const failures: string[] = [];
      if (limit >= 0 && warnings > limit)
        failures.push('Warning budget exceeded (--max-warnings ' + limit + ')');
      if (flags.failOnIncomplete && report.issues.length)
        failures.push('Incomplete coverage (--fail-on-incomplete)');
      if (failures.length) report.failures = failures;
      if (flags.failFast && (errors || failures.length)) {
        if (report.fileCount < files.length) report.selected = files.length;
        break;
      }
    }
    const reason =
      [...(errors ? ['errors'] : []), ...(report.failures ?? [])].join(', ') ||
      'completed';
    log(
      'debug',
      'Checked ' +
        report.fileCount +
        ' of ' +
        files.length +
        ' files. Stop reason: ' +
        reason
    );
    log(
      'verbose',
      'Analysis ' + (performance.now() - ready).toFixed(1) + ' ms'
    );
    if (report.issues.length)
      log('warn', 'Incomplete coverage for this selection');
    return report;
  } finally {
    await registry.dispose();
  }
}
