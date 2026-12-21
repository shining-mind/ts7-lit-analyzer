import {readProgramSource} from '../work.js';
import {ClassTargets} from './class-targets.js';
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
  const semantics = new SnapshotSemantics(options, readProgramSource);
  const targets = new ClassTargets(semantics);
  return {
    semantics,
    collector: new ComponentCollector(semantics, targets),
    memberTypes: new MemberTypeResolver(semantics, targets),
  };
}
