import {defineConfig} from 'vitest/config';
import {defaults} from './vitest-defaults.js';

const unit = ['tests/**/*.unit.test.ts'];
const legacy = ['tests/legacy-*.test.ts'];
const packaging = ['tests/packaging.test.ts'];
const consistency = ['tests/cli-vscode-parity.test.ts'];
const exclude = ['tests/fixtures/**', 'tests/.test-dist/**', ...legacy];

export default defineConfig(({mode}) => ({
  test: {
    ...defaults,
    projects:
      mode === 'legacy'
        ? [{test: {name: 'legacy', include: legacy}}]
        : [
            {test: {name: 'unit', include: unit, exclude}},
            {
              test: {
                name: 'integration',
                include: ['tests/**/*.test.ts'],
                exclude: [...exclude, ...unit, ...packaging, ...consistency],
              },
            },
            {test: {name: 'packaging', include: packaging}},
            {test: {name: 'consistency', include: consistency}},
          ],
  },
}));
