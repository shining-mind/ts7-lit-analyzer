import {expect, test} from 'vitest';
import {
  graph,
  manifest,
  productGraph,
  readLock,
  requireCompatible,
} from './dependencies.js';
import {createTestProject} from '../../project-builder.js';

const lock = readLock('pnpm-lock.yaml');
const original = productGraph('.');
const read = (directory: string) => manifest('.', directory);

test('the installed product graph matches the checked-in graph, independent of test tools', () => {
  const edited = structuredClone(lock);
  delete edited.importers['.'].devDependencies!.vitest;
  expect(graph(edited, read)).toEqual(original);
  expect(productGraph('.', 'node_modules/.pnpm/lock.yaml')).toEqual(original);
});

test('rejects a changed transitive integrity, peer or SDK resolution and broken workspace links', () => {
  const changed = structuredClone(lock);
  const dependency = Object.keys(changed.packages).find((key) =>
    key.startsWith('entities@')
  )!;
  expect(dependency).toBeTruthy();
  changed.packages[dependency] = {resolution: {integrity: 'different'}};
  expect(() =>
    requireCompatible(original, graph(changed, read), 'base')
  ).toThrow('Incompatible pnpm');
  const moved = structuredClone(lock);
  moved.importers['packages/analyzer-core'].dependencies![
    '@ts7-lit-analyzer/cem-analyzer-ts7'
  ].version = 'link:../other';
  expect(() => graph(moved, read)).toThrow('workspace resolution');
  const peer = structuredClone(lock);
  const entry =
    peer.importers['packages/analyzer-cli'].devDependencies![
      '@commander-js/extra-typings'
    ];
  entry.version = entry.version.replace('commander@14.0.3', 'commander@0');
  expect(() => graph(peer, read)).toThrow('Missing locked dependency');
  const compiler = structuredClone(lock);
  compiler.importers['.'].devDependencies!.typescript.specifier = '7.0.0';
  expect(() => graph(compiler, read)).toThrow('Outdated lockfile');
});

test('unsupported resolution inputs fail closed', ({onTestFinished}) => {
  const {write} = createTestProject(onTestFinished);
  const file = write('pnpm-lock.yaml', 'lockfileVersion: "4"');
  expect(() => readLock(file)).toThrow('Unsupported');
});
