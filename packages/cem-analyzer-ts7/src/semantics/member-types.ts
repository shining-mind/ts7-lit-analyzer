import type {Checker, Program, Symbol, Type} from 'typescript/async';
import {
  isClassDeclaration,
  isClassExpression,
  isGetAccessorDeclaration,
  isSetAccessorDeclaration,
  type Declaration,
  type Node,
  type NodeArray,
  type SetAccessorDeclaration,
  type TypeParameterDeclaration,
} from 'typescript/ast';

import type {
  DeclarationEvidence,
  MemberTypeQuery,
  SemanticReference,
  WebComponentRecord,
} from '../contracts.js';
import {findEvidenceNode} from '../discovery/metadata.js';
import {
  collectParameters,
  getTypeIssues,
  memberOrigin,
  selectDeclaration,
} from './collection.js';
import type {SnapshotSemantics} from './snapshot-semantics.js';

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
  private readonly program: Program;
  private readonly checker: Checker;
  private readonly handles: Pick<SnapshotSemantics['handles'], 'storeHandle'>;
  private readonly instanceTypes = new Map<string, Promise<Type | undefined>>();

  constructor({
    program,
    checker,
    handles,
  }: Pick<SnapshotSemantics, 'program' | 'checker' | 'handles'>) {
    this.program = program;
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
    const target = await this.resolveMember(evidence, name, access);
    if (!target) return undefined;

    return {
      text: await this.checker.typeToString(target.type, target.declaration),
      reference: this.handles.storeHandle(
        memberOrigin(evidence.id, name, access),
        {kind: 'type', value: target.type}
      ),
    };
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
    const stored: MaterializedReference[] = [];
    for (const member of record.declaration.members ?? []) {
      const property = await instanceType.getProperty(member.name);
      if (!property) {
        continue;
      }
      const declaration = await selectDeclaration(property);
      if (!declaration) {
        continue;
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
              text: await this.checker.typeToString(returnType, declaration),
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
          text: await this.checker.typeToString(type, declaration),
        };
      }
    }
    return stored;
  }

  private instanceTypeFromEvidence(
    evidence: DeclarationEvidence
  ): Promise<Type | undefined> {
    const cached = this.instanceTypes.get(evidence.id);
    if (cached) return cached;
    const instanceType = this.resolveInstanceType(evidence);
    this.instanceTypes.set(evidence.id, instanceType);
    return instanceType;
  }

  private async resolveInstanceType(
    evidence: DeclarationEvidence
  ): Promise<Type | undefined> {
    const node = await findClassNode(this.program, evidence);
    if (!node) {
      return undefined;
    }
    const symbol = await this.checker.getSymbolOfDeclaration(node);
    const classType = await this.checker.getTypeOfSymbol(symbol);
    const [signature] = await classType.getConstructSignatures();
    return signature
      ? this.checker.getReturnTypeOfSignature(signature)
      : undefined;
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

  const typeParameters = (
    setter.parent as Declaration & {
      typeParameters?: NodeArray<TypeParameterDeclaration>;
    }
  ).typeParameters;
  if (typeParameters?.length) {
    return undefined;
  }

  const parameter = setter.parameters[0];
  if (parameter) {
    return {
      type: await checker.getTypeAtLocation(parameter),
      declaration: parameter,
    };
  }

  return undefined;
}

export async function findClassNode(
  program: Program,
  evidence: DeclarationEvidence
): Promise<Declaration | undefined> {
  const node = await findEvidenceNode(program, evidence);
  if (node && (isClassDeclaration(node) || isClassExpression(node))) {
    return node;
  }
  // Evidence ranges shift after overlays; fall back to the class name so
  // successor queries keep resolving from the current snapshot.
  const sourceFile = await program.getSourceFile(evidence.fileName);
  if (!sourceFile) {
    return undefined;
  }
  const className = evidence.id.split('#').at(-1);
  let found: Declaration | undefined;
  function visit(current: Node): void {
    if (found) {
      return;
    }
    if (
      (isClassDeclaration(current) || isClassExpression(current)) &&
      current.name?.text === className
    ) {
      found = current;
      return;
    }
    current.forEachChild(visit);
  }
  visit(sourceFile);
  return found;
}
