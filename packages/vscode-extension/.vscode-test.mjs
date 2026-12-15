import {defineConfig} from '@vscode/test-cli';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {testHost, version} from './.test-dist/helpers/native-preview.js';

const testDataDirectory = process.env.LIT_TEST_PROFILE;
const executable = process.env.LIT_TEST_VSCODE;
assert.ok(
  testDataDirectory && executable,
  'Run pnpm test:vscode to prepare native-preview'
);
const host = testHost(executable, [
  `--user-data-dir=${join(testDataDirectory, 'profile')}`,
  `--extensions-dir=${join(testDataDirectory, 'extensions')}`,
]);

export default defineConfig({
  files: '.test-dist/test/**/*.test.js',
  version,
  useInstallation: {fromPath: host.vscodeExecutablePath},
  extensionDevelopmentPath: '.',
  workspaceFolder: 'fixtures/orchestration/orchestration.code-workspace',
  launchArgs: host.launchArgs,
  download: {
    timeout: 120000,
  },
  mocha: {
    timeout: 20000,
  },
});
