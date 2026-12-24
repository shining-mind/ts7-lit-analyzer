import {defineConfig} from 'vitest/config';
import {defaults} from '../../tests/vitest-defaults.js';

const unit = ['src/**/*.unit.test.ts', 'test/**/*.unit.test.ts'];

export default defineConfig({
  test: {
    ...defaults,
    projects: [
      {test: {name: 'unit', include: unit}},
      {
        test: {
          name: 'integration',
          include: ['test/**/*.test.ts', 'src/template/rules/*/rule.test.ts'],
          exclude: unit,
        },
      },
    ],
  },
});
