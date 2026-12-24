import {scales} from './reporting/growth.js';
import {join, resolve} from 'node:path';
import {driverImports, isolated, json, launch, timing} from './hosts.js';
import {verifyConsumerWork, type WorkEvent} from './consumer-work.js';
import {controls} from './scenarios/controls.js';
import type {Scenario} from './types.js';

type Step = {elapsed: number; work: WorkEvent[]};
type ConsumerReport = {
  pid: number;
  first: Step;
  edit: Step;
  warm: WorkEvent[];
  client?: ReturnType<typeof timing>;
};

const counts = [1, 4];
function trial(count: number, observe: boolean, baseline = false) {
  return isolated((dir) => {
    const report = join(dir, 'report.json');
    launch(
      [
        ...driverImports(),
        'packages/vscode-extension/e2e/run.ts',
        '--consumers',
        String(count),
        report,
      ],
      resolve(import.meta.dirname, '../..'),
      {...process.env, TS_API_TIMING_DIR: observe ? dir : ''}
    );
    const result = json<ConsumerReport>(report);
    if (observe) {
      result.client = timing(dir, result.pid, 'socket');
      if (!baseline) verifyConsumerWork(result, count);
    }
    return result;
  });
}

export const editorConsumers: Scenario = {
  name: 'editor-consumers',
  sizes: scales('1-open', '4-open', 4, ['firstProblems', 'editToProblems']),
  product: 'editor',
  workload:
    'One and four open consumers, a shared dependency edit and warm providers',
  ...controls(
    counts.map((count) => ({
      label: count + '-open',
      sample() {
        const {first, edit} = trial(count, false);
        return {firstProblems: [first.elapsed], editToProblems: [edit.elapsed]};
      },
      observe: () => trial(count, true),
    }))
  ),
};

if (import.meta.main) {
  for (const count of counts) {
    for (const observe of [false, false, false, true]) {
      const result = trial(count, observe, process.argv.includes('--baseline'));
      console.log(JSON.stringify({count, observe, ...result}));
    }
  }
}
