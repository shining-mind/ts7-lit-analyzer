import {lookup} from '../graph/lookup.js';
import type {WebComponentRecord} from '../contracts.js';
import {mapInBatches} from '../batches.js';
import {BaseDocumentationCache} from '../discovery/base-documentation-cache.js';
import {applySuperclassProvenance} from '../discovery/discovery.js';
import {mergeComponentMetadata} from '../discovery/metadata.js';
import type {FragmentIndex} from '../registry/fragments.js';
import type {ComponentRegistry} from '../registry/component-registry.js';
import {countWork} from '../work.js';
import type {DiscoverySnapshot} from './snapshot-factory.js';

// Metadata merging filters hidden members and adds documentation-only
// fields. Keep its neutral input for classes with multiple source owners.
export function mixedMembers(records: readonly WebComponentRecord[]) {
  const inputs = new Map<string, WebComponentRecord>();
  for (const record of records) {
    const first = record.members[0]?.declaration.fileName;
    if (
      record.members.some((member) => member.declaration.fileName !== first)
    ) {
      inputs.set(record.declarationEvidence.id, {
        ...record,
        declaration: {...record.declaration},
        analysis: {...record.analysis, issues: [...record.analysis.issues]},
      });
    }
  }
  return inputs;
}

/** Moves of a declaration boundary can reorder inherited and own
 * properties. Consult the current checker for order only. */
export async function refreshMemberOrder(
  moved: WebComponentRecord[],
  registry: ComponentRegistry,
  state: DiscoverySnapshot,
  fragments: FragmentIndex | undefined
) {
  if (!moved.length) return;
  const changes = await mapInBatches(moved, 8, async (record) => {
    const names = await state.collector.memberOrder(record.declarationEvidence);
    const indices = new Map(
      record.members.map(({memberName}, i) => [memberName, i])
    );
    const order = names?.flatMap((name) => indices.get(name) ?? []);
    const id = record.declarationEvidence.id;
    if (
      order?.length === record.members.length &&
      order.every((position, i) => position === i)
    )
      return;
    if (
      !order ||
      !fragments ||
      record.analysis.issues.length ||
      order.length !== record.members.length ||
      new Set(order).size !== order.length
    ) {
      registry.discardEnriched(id);
      return;
    }
    countWork('memberReorders');
    return {
      ...record,
      members: order.map((i) => record.members[i]),
      declaration: {
        ...record.declaration,
        members: order.map((i) => record.declaration.members![i]),
      },
    };
  });
  const pending = changes.filter((item) => item !== undefined);
  if (!pending.length || !fragments) return;
  const raw = mixedMembers(pending);
  const updated = await mergeComponentMetadata(
    pending,
    {
      program: state.project.program,
      checker: state.project.checker,
      sourceFiles: [],
      snapshotId: state.snapshotId,
      recovery: state.recovery,
      baseDocumentationCache: new BaseDocumentationCache(),
    },
    fragments
  );
  const modules = lookup(state.indexGraph ?? state.graph).modules;
  for (const record of updated) {
    const id = record.declarationEvidence.id;
    const aliases = registry.getEnriched(id)?.consumerProvenance;
    if (aliases) record.consumerProvenance = aliases;
    applySuperclassProvenance(record, modules);
    registry.setEnriched(record, raw.get(id));
    raw.delete(id);
  }
  for (const id of raw.keys()) registry.discardEnriched(id);
}
