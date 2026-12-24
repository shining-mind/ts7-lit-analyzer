import {registry} from '../registry.js';
import type {Product, Selection} from '../types.js';

export type Request = {
  names: string[];
  all?: boolean | undefined;
  changed?: string[] | undefined;
};

function impact(path: string): Product | 'all' | 'none' {
  if (
    path.startsWith('tests/fixtures/legacy/') ||
    path.startsWith('tests/legacy-') ||
    path === 'tests/performance/legacy-cli-compare.ts' ||
    /^(?:docs|\.agents|openspec)\//.test(path) ||
    /\.md$/i.test(path)
  )
    return 'none';
  if (path.startsWith('packages/analyzer-cli/')) return 'cli';
  if (
    path.startsWith('packages/vscode-extension/') ||
    path.startsWith('tests/editor/')
  )
    return 'editor';
  if (/^packages\/(analyzer-core|cem-analyzer-ts7)\//.test(path)) return 'core';
  return 'all';
}

export function select({names, all, changed}: Request): Selection[] {
  if (
    [names.length > 0, Boolean(all), changed !== undefined].filter(Boolean)
      .length > 1
  ) {
    throw new Error('Choose names, --all or --affected separately');
  }

  for (const name of names) {
    if (!registry.some((item) => item.name === name)) {
      throw new Error(
        'Unknown scenario ' +
          name +
          '. Choose from ' +
          registry.map((item) => item.name).join(', ')
      );
    }
  }

  const affected = new Map((changed ?? []).map((path) => [impact(path), path]));
  return registry.map(({name, product, workload}) => {
    const item = {name, product, workload};
    if (names.length) {
      const selected = names.includes(name);
      return {
        ...item,
        selected,
        reason: selected
          ? 'Selected by name'
          : 'Outside the explicit selection',
      };
    }

    if (all) return {...item, selected: true, reason: 'All current workloads'};
    if (changed) {
      const general = affected.get('all');
      const shared = affected.get('core');
      const direct = affected.get(product);
      if (general)
        return {
          ...item,
          selected: true,
          reason: 'Shared or unknown impact from ' + general,
        };
      if (shared)
        return {
          ...item,
          selected: true,
          reason: 'Core and downstream hosts depend on ' + shared,
        };
      if (direct)
        return {...item, selected: true, reason: 'Product change in ' + direct};
      return {
        ...item,
        selected: false,
        reason: changed.length
          ? 'No relevant product change for ' + product
          : 'No changed files',
      };
    }

    const selected =
      product === 'core' && !name.startsWith('memory') && name !== 'metadata';
    return {
      ...item,
      selected,
      reason: selected
        ? 'Default core and parser suite'
        : 'Available by name or --all',
    };
  });
}
