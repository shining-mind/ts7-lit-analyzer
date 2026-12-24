import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {isolated, launch, timing} from './hosts.js';
import {verifyConsumerWork, type WorkEvent} from './consumer-work.js';

type ConsumerReport = {
  pid: number;
  edit: {work: WorkEvent[]};
  warm: WorkEvent[];
  client?: ReturnType<typeof timing>;
};

for (const count of [1, 4]) {
  for (const observe of [false, false, false, true]) {
    isolated((dir) => {
      const report = join(dir, 'report.json');
      launch(
        [
          '--import',
          import.meta.resolve('tsx/esm'),
          'packages/vscode-extension/e2e/run.ts',
          '--consumers',
          String(count),
          report,
        ],
        process.cwd(),
        {...process.env, TS_API_TIMING_DIR: observe ? dir : ''}
      );
      const result = JSON.parse(readFileSync(report, 'utf8')) as ConsumerReport;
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
