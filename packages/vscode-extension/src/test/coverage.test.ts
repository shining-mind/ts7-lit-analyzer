import {suite, test} from 'vitest';
import assert from 'node:assert/strict';
import type {AnalysisIssue} from '@ts7-lit-analyzer/analyzer-core';
import type {LogOutputChannel} from 'vscode';
import {reportCoverage, type CoverageSummary} from '../host/coverage.js';
import {ExtensionLogger} from '../host/logging.js';

const missing = {
  code: 'unresolved-module',
  fileName: 'index.ts',
  moduleSpecifier: './one.js',
  message: 'private source',
};
const gap = {
  code: 'unsupported',
  range: {start: 1, end: 4},
  message: 'private source',
};

function recording() {
  const lines: string[] = [];
  const logger = new ExtensionLogger('normal', {
    info(line: string) {
      lines.push(line);
    },
  } as LogOutputChannel);

  function project(key: string) {
    let previous: CoverageSummary | undefined;
    return (discovery: AnalysisIssue[] = [], issues: AnalysisIssue[] = []) => {
      previous = reportCoverage(
        logger,
        key,
        previous,
        {issues: discovery, observedImporters: ['index.ts', 'next.ts']},
        [{fileName: 'app.ts', issues}]
      );
      return lines.splice(0);
    };
  }

  function publish(
    files: string[],
    affected: string[],
    observedImporters: string[] | undefined = files
  ) {
    previous = reportCoverage(
      logger,
      'app',
      previous,
      {
        issues: affected.map((fileName) => ({...missing, fileName})),
        ...(observedImporters && {observedImporters}),
      },
      files.map((fileName) => ({
        fileName,
        issues: affected.includes(fileName) ? [{...gap, fileName: 'a.ts'}] : [],
      }))
    );

    return lines.splice(0);
  }

  let previous: CoverageSummary | undefined;
  return {logger, project, publish};
}

suite('Project coverage', () => {
  test('silently drops gaps on close and reports them again on unchanged reopen', () => {
    const {publish} = recording();
    const both = ['a.ts', 'b.ts'];
    const initial = publish(both, ['b.ts']);
    assert.equal(initial.length, 2);
    assert.deepEqual(publish(['a.ts'], []), []);
    assert.deepEqual(publish(['a.ts'], []), []);
    assert.deepEqual(publish(both, ['b.ts']), initial);
    assert.deepEqual(publish(both, ['b.ts']), []);
    assert.deepEqual(publish(['a.ts'], []), []);
    assert.deepEqual(publish(both, []), []);
  });

  test('reports remaining gaps, then only recovers observed owners', () => {
    const {publish} = recording();
    const both = ['a.ts', 'b.ts'];
    const two = publish(both, both);
    const one = publish(['a.ts'], ['a.ts']);
    assert.equal(two.length, 2);
    assert.equal(one.length, 2);
    for (const line of one) {
      assert.match(line, /"count":1}/);
    }

    assert.deepEqual(publish(both, both), two);
    assert.deepEqual(publish(['a.ts'], []), []);
    assert.deepEqual(publish([...both, 'c.ts'], both), two);
    const repaired = publish(both, []);
    assert.equal(repaired.length, 2);
    for (const line of repaired) {
      assert.match(line, /"count":0,"recovered":true/);
    }

    assert.deepEqual(publish(both, []), []);
  });

  test('retained import coverage is independent of the consumer and the issue location', () => {
    const {publish, logger} = recording();
    const both = ['a.ts', 'b.ts'];
    const [discovery, analysis] = publish(both, ['b.ts']);
    assert.deepEqual(publish(['a.ts'], ['b.ts'], both), []);
    assert.deepEqual(publish(both, ['b.ts']), [analysis]);
    assert.deepEqual(publish(['a.ts'], []), []);
    logger.setLevel('verbose');
    assert.deepEqual(publish(['a.ts'], []), []);
    logger.setLevel('normal');
    assert.deepEqual(publish(both, ['b.ts']), [discovery, analysis]);
  });

  test('missing importer evidence cannot authorize recovery', () => {
    const {logger} = recording();
    const entries: string[] = [];
    logger.normal = (event) => entries.push(event);
    const previous = reportCoverage(
      logger,
      'app',
      undefined,
      {issues: [missing]},
      []
    );
    reportCoverage(logger, 'app', previous, {issues: []}, []);
    assert.deepEqual(entries, ['discovery.incomplete']);
  });

  test('compares issue groups independently of order and reports recovery once', () => {
    const {project} = recording();
    const app = project('app');
    const lib = project('lib');
    const other = {...missing, moduleSpecifier: './two.js'};

    assert.deepEqual(app(), []);
    assert.deepEqual(app([missing, other], [gap]), [
      '[INFO] discovery.incomplete {"projectKey":"app","code":"unresolved-module","count":2}',
      '[INFO] analysis.incomplete {"projectKey":"app","code":"unsupported","count":1}',
    ]);
    assert.deepEqual(app([other, missing], [gap]), []);
    assert.equal(lib([missing, other], [gap]).length, 2);
    assert.equal(app([other, other], [gap]).length, 1);
    assert.equal(
      app([{...other, fileName: 'next.ts'}, other], [gap]).length,
      1
    );
    assert.deepEqual(app([], [gap]), [
      '[INFO] discovery.incomplete {"projectKey":"app","code":"unresolved-module","count":0,"recovered":true}',
    ]);
    assert.deepEqual(lib([missing, other], [gap]), []);
    assert.deepEqual(app(), [
      '[INFO] analysis.incomplete {"projectKey":"app","code":"unsupported","count":0,"recovered":true}',
    ]);
    assert.deepEqual(app(), []);
  });

  test('moving either endpoint changes coverage once even at equal counts', () => {
    const app = recording().project('app');
    app([], [gap]);
    for (const range of [
      {start: 2, end: 4},
      {start: 2, end: 5},
    ]) {
      const moved = {...gap, range};
      assert.equal(app([], [moved]).length, 1);
      assert.deepEqual(app([], [moved]), []);
    }
  });

  test('only dedicated detail events expose supplied locations and missing imports', () => {
    const {project, logger} = recording();
    const app = project('app');
    const issues = [gap, {code: 'unsupported', message: 'private source'}];
    const initial = app([missing], issues);
    assert.doesNotMatch(initial.join(''), /private source|\.js|\.ts|range/);

    logger.setLevel('verbose');
    const details = app([missing], issues);
    assert.equal(details.length, 2);
    assert.match(
      details[0],
      /discovery\.incomplete\.details.*index\.ts.*one\.js/
    );
    assert.match(
      details[1],
      /analysis\.incomplete\.details.*app\.ts.*"range":\{"start":1,"end":4\}/
    );
    assert.equal(details[1].match(/"range"/g)?.length, 1);
    assert.doesNotMatch(details.join(''), /private source/);
    assert.deepEqual(app([missing], issues), []);

    logger.setLevel('debug');
    const changed = {...missing, moduleSpecifier: './other.js'};
    const debug = app([changed], issues);
    assert.equal(debug.length, 2);
    assert.match(debug[1], /other\.js/);
    logger.setLevel('normal');
    assert.deepEqual(app([changed], issues), []);
    logger.setLevel('verbose');
    assert.equal(app([changed], issues).length, 2);
  });
});
