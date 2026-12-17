import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {isolated, launch, timing} from './hosts.mjs';
import {verifyConsumerWork} from './consumer-work.mjs';

for (const count of [1, 4]) {
  for (const observe of [false, false, false, true]) {
    isolated((dir) => {
      const report = join(dir, 'report.json');
      launch(
        [
          'packages/vscode-extension/fixtures/native-preview/run.mjs',
          '--consumers',
          String(count),
          report,
        ],
        process.cwd(),
        {...process.env, TS_API_TIMING_DIR: observe ? dir : ''}
      );
      const result = JSON.parse(readFileSync(report, 'utf8'));
      if (observe) {
        result.client = timing(dir, result.pid, 'socket');
        if (!process.argv.includes('--baseline')) {
          verifyConsumerWork(result, count);
        }
      }
      console.log(JSON.stringify({count, observe, ...result}));
    });
  }
}
