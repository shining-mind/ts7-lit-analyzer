import {join, resolve} from 'node:path';
import {driverImports, isolated, json, launch, timing} from './hosts.js';
import {summarize, type Sample} from './statistics.js';
import {controls} from './scenarios/controls.js';
import type {Scenario} from './types.js';
import {verifyProviders} from './provider-evidence.js';

type MapReport = {
  samples: Sample;
  providers?: unknown;
  cold: unknown;
  first: unknown;
  warm: unknown;
  projects: unknown;
  pid: number;
};

function navigation(mapped: boolean, baseline = false) {
  const args = [
    ...driverImports(),
    'tests/performance/editor/declaration-maps.ts',
  ];
  if (mapped) args.push('--mapped');
  if (baseline) args.push('--baseline');

  function trial(observe: boolean) {
    return isolated((dir) => {
      const report = join(dir, 'report.json');
      launch(args, resolve(import.meta.dirname, '../..'), {
        ...process.env,
        MAP_REPORT: report,
        TS_API_TIMING_DIR: observe ? dir : '',
      });
      const {samples, cold, first, warm, projects, pid, providers} =
        json<MapReport>(report);
      return {
        providers,
        samples,
        cold,
        first,
        warm,
        projects,
        client: observe ? timing(dir, pid, 'socket') : undefined,
      };
    });
  }

  return {
    label: mapped ? 'mapped' : 'declaration',
    sample: () => trial(false).samples,
    observe() {
      const {cold, first, warm, projects, client, providers} = trial(true);
      return {cold, first, warm, projects, client, providers};
    },
  };
}

export const editorNavigation: Scenario = {
  name: 'editor-navigation',
  product: 'editor',
  workload:
    'First and warm F12 in two dependencies with and without declaration maps',
  ...controls([navigation(false), navigation(true)]),
  verify(samples, observations) {
    for (const name of ['mapped', 'declaration'])
      verifyProviders((observations[name] as {providers: unknown}).providers, {
        firstF12: 2,
        warmF12: 40,
      });
    return summarize(samples);
  },
};

if (import.meta.main) {
  for (const mapped of [false, true]) {
    const control = navigation(mapped, process.argv.includes('--baseline'));
    const samples = Array.from({length: 3}, control.sample);
    console.log(
      JSON.stringify({
        mapped,
        summary: summarize(samples),
        observations: control.observe(),
      })
    );
  }
}
