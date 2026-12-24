import {basename, dirname, join} from 'node:path';
import type {InlineConfig} from 'vitest/node';

function reporting(): Pick<InlineConfig, 'reporters'> {
  const directory = process.env.LIT_JUNIT_DIR;
  if (!directory) return {};
  const root = process.cwd();
  const owner =
    basename(dirname(root)) === 'packages' ? basename(root) : 'workspace';
  return {
    reporters: [
      'default',
      [
        'junit',
        {
          outputFile: join(directory, owner + '.xml'),
          suiteNameTemplate: '{displayName}/{filename}',
          includeConsoleOutput: false,
        },
      ],
    ],
  };
}

export const defaults = {
  ...reporting(),
  pool: 'forks',
  restoreMocks: true,
  maxWorkers: 4,
  testTimeout: 120_000,
  hookTimeout: 60_000,
} as const;
