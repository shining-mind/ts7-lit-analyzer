import {join} from 'node:path';
import {test} from 'vitest';
import {desktopTest, runDesktopDriver} from '../helpers/desktop-driver.js';
import {extensionRoot} from '../helpers/native-preview.js';

for (const [scenario, driver, option] of [
  ['Native Preview with the bundled SDK', 'run.ts', '--bundled'],
  ['Native Preview with the workspace SDK', 'run.ts', '--workspace'],
  ['CEM cold startup', 'cem-startup.ts', '--verify'],
  ['CEM barrel startup', 'cem-startup.ts', '--verify-barrel'],
  ['selective project refresh', 'run.ts', '--selective'],
  ['markup editing and suggestions', 'run.ts', '--markup'],
]) {
  test(scenario, desktopTest, (context) =>
    runDesktopDriver(context, {
      script: join(extensionRoot, 'e2e', driver),
      args: [option],
    })
  );
}
