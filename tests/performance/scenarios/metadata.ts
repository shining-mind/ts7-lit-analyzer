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
  hoverMs: number[];
  mixedMs: number[];
  counters: Observations;
  coldCounters: Observations;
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
      assert.equal(row.hoverMs.length, 20 * count);
      assert.equal(row.mixedMs.length, 20 * count);
      return {...row, memory: observe ? resources(dir) : undefined};
    });
  }
  return {
    label: count + (manifest ? '-cem' : '-types'),
    sample() {
      const row = trial(false);
      return {cold: [row.cold], hover: row.hoverMs, mixed: row.mixedMs};
    },
    observe() {
      const {
        totals: client,
        counters: work,
        coldCounters,
        clients,
        released,
        memory,
      } = trial(true);
      assert.ok(client);
      return {client, work, coldCounters, clients, released, memory};
    },
  };
}

export const metadata: Scenario = {
  name: 'metadata',
  sizes: ['types', 'cem'].flatMap((label) =>
    scales('1-' + label, '4-' + label, 4, ['cold', 'hover', 'mixed'])
  ),
  product: 'core',
  workload:
    'One and four declaration consumers with and without a manifest, including warm providers',
  ...controls(
    [1, 4].flatMap((count) => [control(count, false), control(count, true)])
  ),
};
