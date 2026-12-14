import type {WebComponentRecord} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import type {RegistryView} from '../../registry.js';

/** Reuse only immutable discovery facts. A refreshed view has a different identity. */
interface Evidence {
  byFile: Map<string, WebComponentRecord[]>;
  conflicts: Set<string>;
}

const indexes = new WeakMap<RegistryView, Evidence>();

export function evidence(view: RegistryView) {
  const cached = indexes.get(view);
  if (cached) return cached;
  const byFile = new Map<string, WebComponentRecord[]>();
  const conflicts = new Set<string>();

  for (const record of view.components()) {
    const file = record.declarationEvidence.fileName;
    const records = byFile.get(file);
    if (records) records.push(record);
    else byFile.set(file, [record]);

    for (const registration of record.registrations) {
      if (
        view.byTagName(registration.tagName) !== record ||
        registration.scope !== 'global'
      )
        conflicts.add(registration.tagName);
    }
  }

  const index = {byFile, conflicts};
  indexes.set(view, index);
  return index;
}
