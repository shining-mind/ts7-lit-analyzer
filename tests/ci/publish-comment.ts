import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFileSync, readFileSync} from 'node:fs';

type Pull = {
  number: number;
  state: string;
  head: {sha: string; ref: string; repo: {id: number} | null};
  base: {sha: string; ref: string};
};
type Run = {
  id: number;
  run_attempt: number;
  path: string;
  event: string;
  conclusion: string;
  head_sha: string;
  head_branch: string;
  head_repository: {id: number; full_name: string};
  pull_requests: Pull[];
};
type Comment = {id: number; user: {login: string}; body: string};
const marker = '<!-- ts7-lit-performance ';

export function currentPull(run: Run, candidates: Pull[]) {
  if (
    run.path !== '.github/workflows/pull-request.yml' ||
    run.event !== 'pull_request' ||
    !['success', 'failure'].includes(run.conclusion)
  )
    return;
  const matches = candidates.filter(
    (pr) =>
      pr.state === 'open' &&
      pr.head.repo?.id === run.head_repository.id &&
      pr.head.ref === run.head_branch &&
      pr.head.sha === run.head_sha
  );
  if (matches.length !== 1) return;
  const [pr] = matches;
  // GitHub can omit the association for a fork. Never take a PR number
  // from a downloaded plan or another candidate-controlled string.
  if (
    run.pull_requests.length &&
    !run.pull_requests.some(
      (link) =>
        link.number === pr.number &&
        link.base.sha === pr.base.sha &&
        link.base.ref === pr.base.ref &&
        link.head.sha === pr.head.sha
    )
  )
    return;
  return pr;
}

export function updateFor(run: Run, comments: Comment[], summary: string) {
  const owned = comments.filter(
    (c) => c.user.login === 'github-actions[bot]' && c.body.startsWith(marker)
  );
  assert.ok(owned.length <= 1, 'Multiple performance comments');
  const current = owned[0];
  const body = marker + run.id + '/' + run.run_attempt + ' -->\n' + summary;
  if (current) {
    const previous = current.body.match(
      /^<!-- ts7-lit-performance (\d+)\/(\d+) -->/
    );
    assert.ok(previous, 'Unknown performance marker');
    if (
      +previous[1] > run.id ||
      (+previous[1] === run.id && +previous[2] > run.run_attempt) ||
      current.body === body
    )
      return;
  }
  return {id: current?.id, body};
}

function api(path: string, ...args: string[]) {
  return execFileSync('gh', ['api', 'repos/{owner}/{repo}/' + path, ...args], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

function pages<T>(path: string): T[] {
  return JSON.parse(api(path, '--paginate', '--slurp')).flat();
}

function main() {
  const run: Run = JSON.parse(
    readFileSync(process.env.GITHUB_EVENT_PATH!, 'utf8')
  ).workflow_run;
  const prefix = 'actions/runs/' + run.id;
  const owner = run.head_repository.full_name.split('/')[0];
  const branch = encodeURIComponent(owner + ':' + run.head_branch);
  const pr = currentPull(
    run,
    pages<Pull>('pulls?state=open&head=' + branch + '&per_page=100')
  );
  if (!pr) return;
  const source = JSON.stringify({
    repository: process.env.GITHUB_REPOSITORY,
    pr: String(pr.number),
    head: pr.head.sha,
    base: pr.base.sha,
    run: String(run.id),
    attempt: String(run.run_attempt),
  });
  if (process.argv[2] === 'prepare') {
    const {jobs} = JSON.parse(
      api(prefix + '/attempts/' + run.run_attempt + '/jobs?per_page=100')
    ) as {jobs: {name: string; conclusion: string}[]};
    const groups = jobs.filter((j) =>
      /^PR \/ Benchmarks \(\d+\)$/.test(j.name)
    );
    if (!groups.length || !groups.every((j) => j.conclusion === 'success'))
      return;
    appendFileSync(
      process.env.GITHUB_OUTPUT!,
      'pr=' + pr.number + '\nsource=' + source + '\n'
    );
    return;
  }

  assert.equal(process.argv[2], 'publish');
  if (source !== process.env.COMPARISON_SOURCE) return;
  const summary = Buffer.from(process.env.COMMENT_BODY!, 'base64').toString(
    'utf8'
  );
  assert.ok(
    summary.startsWith('### Performance comparison\n') &&
      Buffer.byteLength(summary) < 50000
  );
  const path = 'issues/' + pr.number + '/comments';
  const update = updateFor(
    run,
    pages<Comment>(path + '?per_page=100'),
    summary
  );
  if (!update) return;

  // Recheck the run attempt and both endpoints immediately before the write.
  if (JSON.parse(api(prefix)).run_attempt !== run.run_attempt) return;
  const live = currentPull(run, [JSON.parse(api('pulls/' + pr.number))]);
  if (!live || live.base.sha !== pr.base.sha || live.base.ref !== pr.base.ref)
    return;
  const target = update.id ? 'issues/comments/' + update.id : path;
  const response = api(
    target,
    '--method',
    update.id ? 'PATCH' : 'POST',
    '--raw-field',
    'body=' + update.body,
    '--jq',
    '.html_url'
  );
  console.log(response.trim());
}

if (import.meta.main) main();
