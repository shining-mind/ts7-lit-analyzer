import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';

type Run = {
  id: number;
  run_attempt: number;
  head_sha: string;
  conclusion: string | null;
  event: string;
  display_title: string;
  updated_at: string;
};
type Job = {name: string; conclusion: string | null};

/** Only an actual full job can establish success. Look through idle schedules. */
export function lastSuccess(
  sha: string,
  runs: Run[],
  jobs: (run: Run) => Job[]
) {
  for (const run of runs.toSorted(
    (a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id
  )) {
    if (
      !['workflow_dispatch', 'schedule'].includes(run.event) ||
      run.display_title === 'Performance calibration'
    )
      continue;
    if (run.head_sha !== sha || run.conclusion !== 'success') return;
    const full = jobs(run).filter((job) => job.name === 'Full performance');
    if (full.length !== 1) return;
    if (full[0].conclusion === 'success') return run;
    if (run.event !== 'schedule' || full[0].conclusion !== 'skipped') return;
  }
  return undefined;
}

function api(path: string) {
  return JSON.parse(
    execFileSync('gh', ['api', 'repos/{owner}/{repo}/actions/' + path], {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      timeout: 30000,
    })
  );
}

function previous() {
  const branch = encodeURIComponent(process.env.GITHUB_REF_NAME!);
  const runs: Run[] = api(
    'workflows/performance.yml/runs?per_page=100&branch=' + branch
  ).workflow_runs;
  return lastSuccess(
    process.env.GITHUB_SHA!,
    runs.filter((run) => String(run.id) !== process.env.GITHUB_RUN_ID),
    (run) =>
      api('runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs').jobs
  );
}

if (import.meta.main) {
  let verified: Run | undefined;
  if (
    process.env.GITHUB_EVENT_NAME === 'schedule' &&
    process.env.GITHUB_RUN_ATTEMPT === '1'
  ) {
    try {
      verified = previous();
    } catch {
      console.warn('Cannot verify Actions history. Running the full suite.');
    }
  }

  const reason = verified
    ? 'Skipping expensive jobs. [Full run ' +
      verified.id +
      '](' +
      process.env.GITHUB_SERVER_URL +
      '/' +
      process.env.GITHUB_REPOSITORY +
      '/actions/runs/' +
      verified.id +
      '/attempts/' +
      verified.run_attempt +
      ') already passed on this revision.'
    : 'Manual request, rerun or no verified latest full run for this revision.';
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY!,
    process.env.GITHUB_SHA + ' — ' + reason + '\n'
  );
  appendFileSync(process.env.GITHUB_OUTPUT!, 'run=' + !verified + '\n');
}
