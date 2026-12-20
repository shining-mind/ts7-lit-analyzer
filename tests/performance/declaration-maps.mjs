import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {isolated, launch, timing} from './hosts.mjs';
import {summarize} from './statistics.mjs';

const launcher =
  'packages/vscode-extension/fixtures/native-preview/declaration-maps.mjs';
for (const mapped of [false, true]) {
  const args = [launcher];
  if (mapped) args.push('--mapped');
  if (process.argv.includes('--baseline')) args.push('--baseline');

  function trial(observe) {
    return isolated((dir) => {
      const report = join(dir, 'report.json');
      launch(args, process.cwd(), {
        ...process.env,
        MAP_REPORT: report,
        TS_API_TIMING_DIR: observe ? dir : '',
      });
      const result = JSON.parse(readFileSync(report, 'utf8'));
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
