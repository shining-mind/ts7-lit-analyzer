import {scales} from '../reporting/growth.js';
import assert from 'node:assert/strict';
import {join, resolve} from 'node:path';
import {driverImports, isolated, launch, resources} from '../hosts.js';
import {controls} from './controls.js';
import type {Observations, Scenario} from '../types.js';

type Row = {
  count: number;
  manifest: boolean;
  cold: number;
  warm: number;
  mixed: number;
  counters: Observations;
  totals?: Observations;
  clients: number;
  released: number;
};

function control(count: number, manifest: boolean) {
  function trial(observe: boolean) {
    return isolated((dir) => {
      const args = [
        ...driverImports(),
        join(import.meta.dirname, '../metadata.ts'),
        '--trial',
        String(count),
        String(manifest),
      ];
      if (observe) args.push('--resources', join(dir, 'memory.json'));
      const {result} = launch(
        args,
        resolve(import.meta.dirname, '../../..'),
        process.env
      );
      const row = JSON.parse(result.stdout) as Row;
      assert.equal(row.count, count);
      assert.equal(row.manifest, manifest);
      return {...row, memory: observe ? resources(dir) : undefined};
    });
  }
  return {
    label: count + (manifest ? '-cem' : '-types'),
    sample() {
      const row = trial(false);
      return {cold: [row.cold], meanHover: [row.warm], meanMixed: [row.mixed]};
    },
    observe() {
      const {
        totals: client,
        counters: work,
        clients,
        released,
        memory,
      } = trial(true);
      assert.ok(client);
      return {client, work, clients, released, memory};
    },
  };
}

export const metadata: Scenario = {
  name: 'metadata',
  sizes: ['types', 'cem'].flatMap((label) =>
    scales('1-' + label, '4-' + label, 4, ['cold', 'meanHover', 'meanMixed'])
  ),
  product: 'core',
  workload:
    'One and four declaration consumers with and without a manifest, including warm providers',
  ...controls(
    [1, 4].flatMap((count) => [control(count, false), control(count, true)])
  ),
};
