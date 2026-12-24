import {basename, dirname, join} from 'node:path';
import type {InlineConfig} from 'vitest/node';

export function reporting(
  host?: 'extension-host'
): Pick<InlineConfig, 'reporters'> {
  const directory = process.env.LIT_JUNIT_DIR;
  if (!directory) return {};
  const root = process.cwd();
  const owner =
    host ??
    (basename(dirname(root)) === 'packages' ? basename(root) : 'workspace');
  const reporters: InlineConfig['reporters'] = [
    'default',
    [
      'junit',
      {
        outputFile: join(directory, owner + '.xml'),
        suiteNameTemplate: host
          ? 'integration/{filename}'
          : '{displayName}/{filename}',
        includeConsoleOutput: false,
      },
    ],
  ];
  // Keep GitHub annotations. The queue summary checks all required projects together.
  if (process.env.GITHUB_ACTIONS === 'true')
    reporters.push(['github-actions', {jobSummary: {enabled: false}}]);
  return {reporters};
}

export const defaults = {
  ...reporting(),
  pool: 'forks',
  restoreMocks: true,
  maxWorkers: 4,
  testTimeout: 120_000,
  hookTimeout: 60_000,
} as const;
