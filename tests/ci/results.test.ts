import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect, test, vi} from 'vitest';
import {parse} from 'yaml';
import {createTestProject} from '../project-builder.js';
import {reporting} from '../vitest-defaults.js';

test('both Vitest launchers keep annotations and separate JUnit files with one queue summary', ({
  onTestFinished,
}) => {
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  vi.stubEnv('LIT_JUNIT_DIR', undefined);
  expect(reporting()).toEqual({});
  expect(reporting('extension-host')).toEqual({});
  vi.stubEnv('LIT_JUNIT_DIR', '/reports');
  vi.stubEnv('GITHUB_ACTIONS', 'true');
  for (const host of [undefined, 'extension-host'] as const) {
    const config = JSON.parse(JSON.stringify(reporting(host)));
    expect(config.reporters).toContainEqual([
      'github-actions',
      {jobSummary: {enabled: false}},
    ]);
    expect(config.reporters).toContainEqual([
      'junit',
      expect.objectContaining({
        outputFile: join('/reports', (host ?? 'workspace') + '.xml'),
        suiteNameTemplate: host
          ? 'integration/{filename}'
          : '{displayName}/{filename}',
      }),
    ]);
  }
});

test('performance steps redirect only the benchmark stdout inside Xvfb', () => {
  for (const [file, count] of [
    ['checks', 1],
    ['performance', 3],
  ] as const) {
    const {jobs} = parse(
      readFileSync('.github/workflows/' + file + '.yml', 'utf8')
    );
    const steps = Object.values<{steps: {shell?: string; run?: string}[]}>(jobs)
      .flatMap((job) => job.steps)
      .filter((step) => step.run?.includes('--prepare'));
    expect(steps).toHaveLength(count);
    for (const {shell, run} of steps) {
      // xvfb-run can merge the streams before an outer redirect sees them.
      expect(shell).toMatch(/^xvfb-run -a bash .*\{0\}$/);
      expect(run).not.toContain('xvfb-run');
      expect(run).toMatch(/> "[^"]+\.json"/);
    }
  }
});

function report(...projects: string[]) {
  const suites = projects.map(
    (name) =>
      '<testsuite name="' + name + '/test.ts" tests="1"><testcase/></testsuite>'
  );
  return (
    '<testsuites tests="' +
    suites.length +
    '">' +
    suites.join('') +
    '</testsuites>'
  );
}

// Exercise the composite action on the runner that supplies its Python shell.
test.runIf(process.env.GITHUB_ACTIONS === 'true')(
  'JUnit accounting distinguishes skipped tests from absent, empty and failed suites',
  ({onTestFinished}) => {
    const {root, write} = createTestProject(onTestFinished);
    const action = parse(
      readFileSync('.github/actions/test-results/action.yml', 'utf8')
    );
    const summary = join(root, 'summary');
    function summarize(success: boolean) {
      write('summary', '');
      const result = spawnSync('python3', ['-c', action.runs.steps[0].run], {
        encoding: 'utf8',
        env: {
          ...process.env,
          RUNNER_TEMP: root,
          QUEUE: 'Editor',
          GITHUB_STEP_SUMMARY: summary,
        },
      });
      expect(result.status, result.stderr).toBe(success ? 0 : 1);
      return readFileSync(summary, 'utf8');
    }

    write(
      'junit/workspace.xml',
      report('consistency', 'consistency').replace(
        '<testcase/>',
        '<testcase><skipped/></testcase>'
      )
    );
    write('junit/vscode-extension.xml', report('unit', 'e2e', 'vsix'));
    expect(summarize(false)).toContain('extension-host (missing');
    const host = 'junit/extension-host.xml';
    write(host, report());
    expect(summarize(false)).toContain('no executed tests');
    write(
      host,
      report('integration').replace(
        '<testcase/>',
        '<testcase><failure/></testcase>'
      )
    );
    expect(summarize(false)).toContain('integration | 0 | 1 | 0');
    write(
      host,
      report('integration', 'unhandled').replace(
        'name="unhandled/test.ts" tests="1"><testcase/>',
        'name="vitest unhandled errors" tests="1"><testcase><error/></testcase>'
      )
    );
    const errors = summarize(false);
    expect(errors).toContain('extension-host / integration | 1 | 0 | 0');
    expect(errors).toContain('extension-host / unhandled | 0 | 1 | 0');
    expect(errors).not.toContain('missing or invalid XML');
    write(host, report('unknown', 'integration'));
    const unexpected = summarize(false);
    expect(unexpected).toContain(
      'extension-host / unexpected coverage | 1 | 0 | 0'
    );
    expect(unexpected).toContain('extension-host / integration | 1 | 0 | 0');
    expect(unexpected).not.toContain('missing or invalid XML');
    write(host, report('integration'));
    expect(summarize(true)).toContain('consistency | 1 | 0 | 1');
    write('junit/vscode-extension.xml', report('unit', 'e2e'));
    expect(summarize(false)).toContain('vsix (no executed tests)');
  }
);
