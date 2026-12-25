import {join} from 'node:path';
import {expect, test} from 'vitest';
import {createTestProject} from '../project-builder.js';
import {execute} from '../performance/runner/execute.js';
import type {Report} from '../performance/reporting/report.js';
import type {Scenario} from '../performance/types.js';
import {pairs} from './assessment.js';
import {assessGroups, comparisonPlan} from './performance.js';

test('one decision requires every current group and binds each report', async ({
  onTestFinished,
}) => {
  const {root, write} = createTestProject(onTestFinished);
  const run = {
    pr: '7',
    run: '30',
    attempt: '2',
    base: 'a'.repeat(40),
    head: 'b'.repeat(40),
    changedLockfiles: [],
  };
  const names = ['cli-reference', 'cli-catalog'];
  const driver: Scenario = {
    name: names[0],
    product: 'cli',
    workload: 'fixture',
    sample: () => ({run: [30]}),
  };
  const result = await execute(driver, driver, pairs);
  const commit = (id: string) => ({id, kind: 'commit', revision: id});
  function fixture(group: number, index: number) {
    const selection = names.map((name, i) => ({
      name,
      product: driver.product,
      workload: driver.workload,
      selected: i === index,
      reason: 'test',
    }));
    const plan = comparisonPlan(run, group, selection);
    expect(plan.command).toContain('--single-series');
    expect(comparisonPlan(run, group, selection, false).command).not.toContain(
      '--single-series'
    );
    const report: Report = {
      schemaVersion: 2,
      selection,
      command: plan.command,
      environment: {
        revision: run.head,
        dirty: false,
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        typescript: '7.1.0-beta',
        cpu: 'runner-' + group,
        repeats: 20,
        largeEditRepeats: 4,
      },
      inputs: {
        base: commit(run.base),
        head: commit(run.head),
        pairs,
        workload: {id: 'c'.repeat(64)},
      },
      results: {
        [names[index]]: result,
        [names[1 - index]]: {
          status: 'skipped',
          reason: 'other group',
          attempts: [],
        },
      },
    };
    const folder = 'artifacts/performance-30-2-' + group;
    function save(value = report, manifest = plan) {
      write(folder + '/plan.json', JSON.stringify(manifest));
      write(folder + '/report.json', JSON.stringify(value));
    }
    return {plan, report, save};
  }

  const dir = join(root, 'artifacts');
  const first = fixture(1, 0);
  const second = fixture(2, 1);
  const plans = [first.plan, second.plan];
  const assess = () => assessGroups(dir, plans);
  second.save();
  expect(assess).toThrow('Unexpected measurement groups');
  first.save();
  const complete = assess();
  expect([...complete.decisions.keys()]).toEqual(names);
  expect(assess().digest).toBe(complete.digest);
  second.save({
    ...second.report,
    environment: {...second.report.environment!, cpu: 'other'},
  });
  expect(assess().digest).not.toBe(complete.digest);
  second.save(second.report, {...second.plan, attempt: '1'});
  expect(assess).toThrow('Stale');
  second.save(first.report);
  expect(assess).toThrow('Wrong comparison command');
  second.save({
    ...second.report,
    inputs: {...second.report.inputs, workload: {id: 'd'.repeat(64)}},
  });
  expect(assess).toThrow('Incompatible measurement groups');
  second.save({
    ...second.report,
    environment: {...second.report.environment!, typescript: 'other'},
  });
  expect(assess).toThrow('Incompatible measurement groups');
  const duplicate = fixture(2, 0);
  duplicate.save();
  expect(() => assessGroups(dir, [first.plan, duplicate.plan])).toThrow(
    'Duplicate scenario'
  );
  second.save();
  fixture(3, 0).save();
  expect(assess).toThrow('Unexpected measurement groups');
});
