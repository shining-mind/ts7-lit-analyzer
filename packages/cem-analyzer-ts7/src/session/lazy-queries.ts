import type {DeclarationEvidence, SemanticReference} from '../contracts.js';
import type {SnapshotServices} from '../semantics/index.js';

interface LazyQuery {
  reference: SemanticReference;
  classEvidence: DeclarationEvidence;
  memberName: string;
  access: 'read' | 'write' | 'signature';
}

/**
 * Tracks issued lazy type queries so references of structurally reused
 * records keep resolving through successor snapshots. References of
 * invalidated records are dropped and rejected: a stale reference must not
 * silently acquire the member's new type.
 */
export class LazyQueryTracker {
  private readonly queries = new Map<string, LazyQuery>();

  track(
    reference: SemanticReference,
    classEvidence: DeclarationEvidence,
    memberName: string,
    access: LazyQuery['access']
  ): void {
    this.queries.set(
      `${reference.projectId}:${reference.snapshotId}:${reference.id}`,
      {reference, classEvidence, memberName, access}
    );
  }

  registerSuccessors(
    {
      semantics,
      memberTypes,
    }: Pick<SnapshotServices, 'semantics' | 'memberTypes'>,
    reusedComponentIds: ReadonlySet<string>
  ): void {
    for (const [key, query] of this.queries) {
      if (!reusedComponentIds.has(query.classEvidence.id)) {
        this.queries.delete(key);
      } else {
        const {reference, classEvidence, memberName, access} = query;
        const kind = access === 'signature' ? 'signature' : 'type';
        semantics.handles.registerSuccessor(reference, kind, async () => {
          const resolved = await memberTypes.resolveReference(
            classEvidence,
            memberName,
            access
          );
          if (!resolved) {
            throw new Error(
              `Cannot resolve successor ${access} for ${classEvidence.id}.${memberName}`
            );
          }
          return resolved;
        });
      }
    }
  }
}
