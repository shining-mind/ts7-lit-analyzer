import {ComponentCollector} from './collector.js';
import {MemberTypeResolver} from './member-types.js';
import {
  SnapshotSemantics,
  type SnapshotSemanticsOptions,
} from './snapshot-semantics.js';

export interface SnapshotServices {
  semantics: SnapshotSemantics;
  collector: ComponentCollector;
  memberTypes: MemberTypeResolver;
}

export function createSnapshotServices(
  options: SnapshotSemanticsOptions
): SnapshotServices {
  const semantics = new SnapshotSemantics(options);
  return {
    semantics,
    collector: new ComponentCollector(semantics),
    memberTypes: new MemberTypeResolver(semantics),
  };
}
