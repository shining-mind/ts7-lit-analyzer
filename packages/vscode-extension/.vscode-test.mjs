import {defineConfig} from '@vscode/test-cli';
import assert from 'node:assert/strict';
import {join} from 'node:path';

const testDataDirectory = process.env.LIT_TEST_PROFILE;
assert.ok(testDataDirectory, 'Run pnpm test:vscode to prepare native-preview');

export default defineConfig({
  files: '.test-dist/test/**/*.test.js',
  version: '1.140.0',
  extensionDevelopmentPath: '.',
  workspaceFolder: 'fixtures/orchestration/orchestration.code-workspace',
  launchArgs: [
    `--user-data-dir=${join(testDataDirectory, 'profile')}`,
    `--extensions-dir=${join(testDataDirectory, 'extensions')}`,
  ],
  download: {
    timeout: 120000,
  },
  mocha: {
    timeout: 20000,
  },
});
