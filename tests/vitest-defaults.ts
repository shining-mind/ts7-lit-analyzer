import {fileURLToPath} from 'node:url';

// Only unit projects resolve workspace APIs from source. Integration and
// installation tests must exercise the declared package exports.
export const unitSources = {
  alias: [
    ['cem-analyzer-ts7/embedded', 'cem-analyzer-ts7/src/embedded'],
    ['cem-analyzer-ts7', 'cem-analyzer-ts7/src/index'],
    [
      'analyzer-core/project-settings',
      'analyzer-core/src/project-settings/index',
    ],
    ['analyzer-core', 'analyzer-core/src/index'],
  ].map(([entry, source]) => ({
    find: new RegExp('^@ts7-lit-analyzer/' + entry + '$'),
    replacement: fileURLToPath(
      new URL('../packages/' + source + '.ts', import.meta.url)
    ),
  })),
};

export const defaults = {
  pool: 'forks',
  restoreMocks: true,
  maxWorkers: 4,
  testTimeout: 120_000,
  hookTimeout: 60_000,
} as const;
