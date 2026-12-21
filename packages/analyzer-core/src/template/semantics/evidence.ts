import {countWork} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {registrationLayout, type RegistryView} from '../../registry.js';

/** Share only positions and names whose keys were verified by the registry. */
interface Evidence {
  byFile: Map<string, number[]>;
  conflicts: Set<string>;
}

const indexes = new WeakMap<object, Evidence>();

export function declarationsIn(view: RegistryView, file: string) {
  const positions = evidence(view).byFile.get(file);
  const records = view.components();
  return positions?.map((i) => records[i]) ?? [];
}

export function evidence(view: RegistryView) {
  const layout = registrationLayout(view);
  const cached = indexes.get(layout);
  if (cached) return cached;
  const byFile = new Map<string, number[]>();
  const conflicts = new Set<string>();

  const components = view.components();
  countWork('templateLookupRecords', components.length);
  for (const [i, record] of components.entries()) {
    const file = record.declarationEvidence.fileName;
    const records = byFile.get(file);
    if (records) records.push(i);
    else byFile.set(file, [i]);

    for (const registration of record.registrations) {
      if (
        view.byTagName(registration.tagName) !== record ||
        registration.scope !== 'global'
      )
        conflicts.add(registration.tagName);
    }
  }

  const index = {byFile, conflicts};
  indexes.set(layout, index);
  return index;
}
