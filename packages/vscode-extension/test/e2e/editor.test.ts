import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {test} from 'vitest';
import {extensionRoot, repository} from '../helpers/native-preview.js';

test.each([
  ['Native Preview with the bundled SDK', 'run.ts', '--bundled'],
  ['Native Preview with the workspace SDK', 'run.ts', '--workspace'],
  ['CEM cold startup', 'cem-startup.ts', '--verify'],
  ['CEM barrel startup', 'cem-startup.ts', '--verify-barrel'],
  ['selective project refresh', 'run.ts', '--selective'],
  ['markup editing and suggestions', 'run.ts', '--markup'],
])('%s', (_scenario, driver, option) => {
  execFileSync(
    process.execPath,
    ['--import', 'tsx/esm', join(extensionRoot, 'e2e', driver), option],
    {
      cwd: repository,
      env: {...process.env, NODE_PATH: undefined},
      stdio: 'inherit',
    }
  );
});
