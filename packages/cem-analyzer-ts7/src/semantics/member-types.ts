import type {Checker, Symbol, Type} from 'typescript/async';
import {
  isGetAccessorDeclaration,
  isSetAccessorDeclaration,
  type Declaration,
  type SetAccessorDeclaration,
} from 'typescript/ast';

import {mapInBatches} from '../batches.js';
import type {
  DeclarationEvidence,
  MemberTypeQuery,
  SemanticReference,
  WebComponentRecord,
} from '../contracts.js';
import type {ClassTargets} from './class-targets.js';
import {
  collectParameters,
  displayType,
  getTypeIssues,
  isPrivateOrProtected,
  memberOrigin,
  selectDeclaration,
} from './collection.js';
import type {SnapshotSemantics} from './snapshot-semantics.js';
import {isResolvedWriteType} from './write-type.js';

export interface MaterializedReference {
  memberName: string;
  reference: SemanticReference;
  access: 'read' | 'signature';
}

/**
 * Resolves member types on demand from the current snapshot and materializes
 * CEM type text at query or serialization time. Lazy records keep evidence
 * only; nothing here retains eagerly materialized text.
 */
export class MemberTypeResolver {
  private readonly targets: ClassTargets;
  private readonly checker: Checker;
  private readonly handles: Pick<SnapshotSemantics['handles'], 'storeHandle'>;
  private readonly queries = new Map<
    string,
    Promise<MemberTypeQuery | undefined>
  >();

  constructor(
    {checker, handles}: Pick<SnapshotSemantics, 'checker' | 'handles'>,
    targets: ClassTargets
  ) {
    this.targets = targets;
    this.checker = checker;
    this.handles = handles;
  }

  private async resolveMember(
    evidence: DeclarationEvidence,
    name: string,
    access: 'read' | 'write'
  ) {
    const instance = await this.instanceTypeFromEvidence(evidence);
    const property = await instance?.getProperty(name);
    if (!property) return undefined;

    const declaration = await selectDeclaration(property);
    if (!declaration) return undefined;

    const type = await this.checker.getTypeOfSymbolAtLocation(
      property,
      declaration
    );
    const target =
      access === 'write'
        ? await resolveMemberWriteType(
            this.checker,
            property,
            declaration,
            type
          )
        : {type, declaration};

    if (
      !target ||
      getTypeIssues(name, target.type, evidence, target.declaration).length > 0
    ) {
      return undefined;
    }

    return target;
  }

  async getMemberTypeQuery(
    evidence: DeclarationEvidence,
    name: string,
    access: 'read' | 'write'
  ): Promise<MemberTypeQuery | undefined> {
    const origin = memberOrigin(evidence.id, name, access);
    let pending = this.queries.get(origin);
    if (!pending) {
      pending = this.resolveMember(evidence, name, access).then(
        async (target) => {
          if (!target) return undefined;
          return {
            text: await displayType(
              this.checker,
              target.type,
              target.declaration
            ),
            reference: this.handles.storeHandle(origin, {
              kind: 'type',
              value: target.type,
            }),
          };
        }
      );
      this.queries.set(origin, pending);
      // A caller can probe arbitrary names. Retain only successful lookups.
      pending.then(
        (query) => {
          if (!query) this.queries.delete(origin);
        },
        () => this.queries.delete(origin)
      );
    }

    const query = await pending;
    return query && {...query};
  }

  /** Rebind only the requested handle without materializing display text. */
  async resolveReference(
    evidence: DeclarationEvidence,
    name: string,
    access: 'read' | 'write' | 'signature'
  ): Promise<SemanticReference | undefined> {
    const target = await this.resolveMember(
      evidence,
      name,
      access === 'write' ? 'write' : 'read'
    );
    if (!target) return undefined;

    const origin = memberOrigin(evidence.id, name, access);
    if (access === 'signature') {
      const [signature] = await target.type.getCallSignatures();
      return (
        signature &&
        this.handles.storeHandle(origin, {kind: 'signature', value: signature})
      );
    }

    return this.handles.storeHandle(origin, {kind: 'type', value: target.type});
  }

  async materializeRecordTypes(
    record: WebComponentRecord
  ): Promise<MaterializedReference[]> {
    const instanceType = await this.instanceTypeFromEvidence(
      record.declarationEvidence
    );
    if (!instanceType) {
      return [];
    }
    const semanticsByName = new Map(
      record.members.map((member) => [member.memberName, member])
    );
    const groups = await mapInBatches(
      record.declaration.members ?? [],
      64,
      async (member) => {
        const stored: MaterializedReference[] = [];
        const property = await instanceType.getProperty(member.name);
        if (!property) {
          return stored;
        }
        const declaration = await selectDeclaration(property);
        if (!declaration) {
          return stored;
        }
        const type = await this.checker.getTypeOfSymbolAtLocation(
          property,
          declaration
        );
        const reference = this.handles.storeHandle(
          memberOrigin(record.declarationEvidence.id, member.name, 'read'),
          {kind: 'type', value: type}
        );
        const semantics = semanticsByName.get(member.name);
        if (semantics) {
          semantics.type = reference;
        }
        stored.push({memberName: member.name, reference, access: 'read'});
        if (member.kind === 'method') {
          const [signature] = await type.getCallSignatures();
          if (signature) {
            if (semantics) {
              semantics.signature = this.handles.storeHandle(
                memberOrigin(
                  record.declarationEvidence.id,
                  member.name,
                  'signature'
                ),
                {kind: 'signature', value: signature}
              );
              stored.push({
                memberName: member.name,
                reference: semantics.signature,
                access: 'signature',
              });
            }
            const returnType =
              await this.checker.getReturnTypeOfSignature(signature);
            member.return = {
              type: {
                text: await displayType(this.checker, returnType, declaration),
              },
            };
            member.parameters = await collectParameters(
              this.checker,
              signature,
              declaration,
              [],
              true
            );
          }
        } else {
          member.type = {
            text: await displayType(this.checker, type, declaration),
          };
        }
        return stored;
      }
    );
    return groups.flat();
  }

  private async instanceTypeFromEvidence(evidence: DeclarationEvidence) {
    return (await this.targets.fromEvidence(evidence))?.instanceType;
  }
}

export async function resolveMemberWriteType(
  checker: Checker,
  symbol: Symbol,
  readDeclaration: Declaration,
  readType: Type,
  readonly?: boolean
): Promise<{type: Type; declaration: Declaration} | undefined> {
  const setters: SetAccessorDeclaration[] = [];
  let hasGetter = false;
  const handles = symbol.valueDeclaration
    ? [symbol.valueDeclaration, ...symbol.declarations]
    : symbol.declarations;

  for (const handle of handles) {
    const declaration = await handle.resolve();
    if (declaration && isSetAccessorDeclaration(declaration)) {
      setters.push(declaration);
    }
    hasGetter ||= declaration ? isGetAccessorDeclaration(declaration) : false;
  }

  const setter =
    setters.find(
      (declaration) => declaration.getSourceFile().isDeclarationFile
    ) ?? setters[0];
  if (!setter) {
    return hasGetter || (readonly ?? (await checker.isReadonlySymbol(symbol)))
      ? undefined
      : {type: readType, declaration: readDeclaration};
  }

  const parameter = setter.parameters[0];
  if (!parameter || isPrivateOrProtected(setter)) {
    return undefined;
  }

  // The public checker exposes the declaration parameter, never a
  // specialized setter. An open write cannot use the getter as a substitute.
  const type = await checker.getTypeAtLocation(parameter);
  // Let the existing issue collector record an explicit checker error.
  return type.isErrorType() ||
    (await isResolvedWriteType(checker, type, 'setter'))
    ? {type, declaration: parameter}
    : undefined;
}
