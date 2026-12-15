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
      previous = reportCoverage(logger, key, previous, discovery, [
        {fileName: 'app.ts', issues},
      ]);
      return lines.splice(0);
    };
  }

  return {logger, project};
}

suite('Project coverage', () => {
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
