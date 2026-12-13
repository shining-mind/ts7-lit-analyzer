import type {MemberSemantics, WebComponentRecord} from '../contracts.js';
import type {ComponentCollector} from '../semantics/collector.js';
import type {SemanticHandleStore} from '../semantics/handles.js';

/** Recollect a reused class once, only when its first old reference is used. */
export function registerRecordSuccessors(
  record: WebComponentRecord,
  collector: Pick<ComponentCollector, 'collectClassSemantics'>,
  handles: Pick<SemanticHandleStore, 'registerSuccessor'>
): void {
  const evidence = record.declarationEvidence;
  let current: Promise<Map<string, MemberSemantics>> | undefined;
  async function collectMembers() {
    const component = await collector.collectClassSemantics(evidence, true);
    return new Map(
      component?.members.map((member) => [member.memberName, member])
    );
  }

  for (const member of record.members) {
    for (const role of ['type', 'writeType', 'signature'] as const) {
      const previous = member[role];
      if (!previous) continue;

      const kind = role === 'signature' ? 'signature' : 'type';
      const name = member.memberName;
      handles.registerSuccessor(previous, kind, async () => {
        current ??= collectMembers();
        const reference = (await current).get(name)?.[role];
        if (!reference) {
          throw new Error(
            `Cannot resolve successor ${role} for ${evidence.id}.${name}`
          );
        }
        return reference;
      });
    }
  }
}
