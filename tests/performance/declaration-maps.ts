import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {isolated, launch, timing} from './hosts.js';
import {summarize, type Sample} from './statistics.js';

type MapReport = {
  samples: Sample;
  cold: unknown;
  first: unknown;
  warm: unknown;
  projects: unknown;
  pid: number;
};

const launcher = 'tests/performance/editor/declaration-maps.ts';
for (const mapped of [false, true]) {
  const args = ['--import', import.meta.resolve('tsx/esm'), launcher];
  if (mapped) args.push('--mapped');
  if (process.argv.includes('--baseline')) args.push('--baseline');

  function trial(observe: false): Sample;
  function trial(observe: true): {
    cold: unknown;
    first: unknown;
    warm: unknown;
    projects: unknown;
    client: ReturnType<typeof timing>;
  };
  function trial(observe: boolean) {
    return isolated((dir) => {
      const report = join(dir, 'report.json');
      launch(args, process.cwd(), {
        ...process.env,
        MAP_REPORT: report,
        TS_API_TIMING_DIR: observe ? dir : '',
      });
      const result = JSON.parse(readFileSync(report, 'utf8')) as MapReport;
      if (!observe) return result.samples;
      const {cold, first, warm, projects, pid} = result;
      return {cold, first, warm, projects, client: timing(dir, pid, 'socket')};
    });
  }

  const samples = Array.from({length: 3}, () => trial(false));
  console.log(
    JSON.stringify({
      mapped,
      summary: summarize(samples),
      observations: trial(true),
    })
  );
}
