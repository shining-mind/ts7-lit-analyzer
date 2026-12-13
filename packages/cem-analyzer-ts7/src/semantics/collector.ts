import type {
  ClassField,
  ClassMember,
  ClassMethod,
  CustomElementDeclaration,
  Reference,
} from 'custom-elements-manifest';
import {
  SymbolFlags,
  type Checker,
  type Program,
  type Symbol,
} from 'typescript/async';
import type {Declaration} from 'typescript/ast';

import {AnalysisCapability} from '../contracts.js';
import type {
  AnalysisIssue,
  DeclarationEvidence,
  MemberSemantics,
  ProjectIdentity,
  WebComponentRecord,
} from '../contracts.js';
import {findClassNode, resolveMemberWriteType} from './member-types.js';
import {
  collectParameters,
  createDeclarationEvidence,
  getInheritedFrom,
  getTypeIssues,
  isMethod,
  isPrivateOrProtected,
  memberOrigin,
  selectDeclaration,
} from './collection.js';
import type {SnapshotSemantics} from './snapshot-semantics.js';

export interface CollectSourceFileOptions {
  materializeTypes?: boolean;
  candidates?: ReadonlySet<string>;
}

type CollectionContext = Pick<
  SnapshotSemantics,
  'program' | 'checker' | 'project' | 'handles'
>;

export class ComponentCollector {
  private readonly program: Program;
  private readonly checker: Checker;
  private readonly project: ProjectIdentity;
  private readonly handles: Pick<SnapshotSemantics['handles'], 'storeHandle'>;

  constructor(context: CollectionContext) {
    this.program = context.program;
    this.checker = context.checker;
    this.project = context.project;
    this.handles = context.handles;
  }

  async collectSourceFile(
    fileName: string,
    options?: CollectSourceFileOptions
  ): Promise<WebComponentRecord[]> {
    const materializeTypes = options?.materializeTypes ?? true;
    const candidates = options?.candidates;
    const sourceFile = await this.program.getSourceFile(fileName);
    if (!sourceFile) {
      return [];
    }
    const moduleSymbol = await this.checker.getSymbolOfSourceFile(fileName);
    if (!moduleSymbol) {
      return [];
    }

    const components: WebComponentRecord[] = [];
    for (const exportSymbol of await this.checker.getExportsOfModule(
      moduleSymbol
    )) {
      const classSymbol =
        exportSymbol.flags & SymbolFlags.Alias
          ? await this.checker.getAliasedSymbol(exportSymbol)
          : exportSymbol;
      const component = await this.collectClass(
        exportSymbol,
        classSymbol,
        materializeTypes,
        candidates
      );
      if (component) {
        components.push(component);
      }
    }
    return components;
  }

  async collectClassSemantics(
    evidence: DeclarationEvidence,
    materializeTypes: boolean
  ): Promise<WebComponentRecord | undefined> {
    const node = await findClassNode(this.program, evidence);
    if (!node) {
      return undefined;
    }
    const symbol = await this.checker.getSymbolOfDeclaration(node);
    return this.collectClass(symbol, symbol, materializeTypes);
  }

  private async collectClass(
    exportSymbol: Symbol,
    classSymbol: Symbol,
    materializeTypes: boolean,
    candidates?: ReadonlySet<string>
  ): Promise<WebComponentRecord | undefined> {
    const classType = await this.checker.getTypeOfSymbol(classSymbol);
    const [constructSignature] = await classType.getConstructSignatures();
    if (!constructSignature) {
      return undefined;
    }

    const instanceType =
      await this.checker.getReturnTypeOfSignature(constructSignature);
    const classDeclaration = await selectDeclaration(classSymbol);
    if (!classDeclaration) {
      return undefined;
    }

    const className =
      (classDeclaration as Declaration & {name?: {text: string}}).name?.text ??
      classSymbol.name;

    const declarationEvidence = createDeclarationEvidence(
      classDeclaration,
      className,
      exportSymbol.name
    );
    if (candidates && !candidates.has(declarationEvidence.id)) {
      return undefined;
    }

    const declaration: CustomElementDeclaration = {
      kind: 'class',
      name: className,
      customElement: true,
      members: [],
      attributes: [],
      events: [],
      slots: [],
      cssParts: [],
      cssProperties: [],
      cssStates: [],
    };

    const description = await classSymbol.getDocumentationComment(this.checker);
    if (description) {
      declaration.description = description;
    }

    const [baseType] = (await instanceType.getBaseTypes()) ?? [];
    const baseSymbol = await baseType?.getSymbol();
    if (baseSymbol) {
      declaration.superclass = await this.createSuperclassReference(baseSymbol);
    }

    const members: MemberSemantics[] = [];
    const issues: AnalysisIssue[] = [];

    for (const memberSymbol of await instanceType.getProperties()) {
      const collected = await this.collectMember(
        memberSymbol,
        declarationEvidence.id,
        className,
        materializeTypes
      );

      if (collected) {
        declaration.members?.push(collected.member);
        members.push(collected.semantics);
        issues.push(...collected.issues);
      }
    }

    return {
      declaration,
      declarationEvidence,
      project: this.project,
      registrations: [],
      members,
      analysis: {
        complete: issues.length === 0 ? AnalysisCapability.semantics : 0,
        incomplete: issues.length === 0 ? 0 : AnalysisCapability.semantics,
        issues,
      },
    };
  }

  /**
   * Resolves the base class through its authoritative declaration so the
   * reference carries the declaration module path. Built-in library bases keep
   * a name-only reference; package identity is attached later from the module
   * graph, which knows canonical dependency packages.
   */
  private async createSuperclassReference(
    baseSymbol: Symbol
  ): Promise<Reference> {
    const baseDeclaration = await selectDeclaration(baseSymbol);
    if (!baseDeclaration) {
      return {name: baseSymbol.name};
    }
    const sourceFile = baseDeclaration.getSourceFile();
    if (await this.program.isSourceFileDefaultLibrary(sourceFile)) {
      return {name: baseSymbol.name};
    }
    return {name: baseSymbol.name, module: sourceFile.fileName};
  }

  private async collectMember(
    memberSymbol: Symbol,
    ownerId: string,
    className: string,
    materializeTypes: boolean
  ): Promise<
    | {member: ClassMember; semantics: MemberSemantics; issues: AnalysisIssue[]}
    | undefined
  > {
    const declaration = await selectDeclaration(memberSymbol);
    if (!declaration || memberSymbol.name.startsWith('#')) {
      return undefined;
    }

    const sourceFile = declaration.getSourceFile();
    if (await this.program.isSourceFileDefaultLibrary(sourceFile)) {
      return undefined;
    }
    if (isPrivateOrProtected(declaration)) {
      return undefined;
    }

    const inheritedFrom = getInheritedFrom(declaration, className);
    const memberEvidence = createDeclarationEvidence(
      declaration,
      `${inheritedFrom?.name ?? className}.${memberSymbol.name}`
    );
    const memberType = await this.checker.getTypeOfSymbolAtLocation(
      memberSymbol,
      declaration
    );
    const description = await memberSymbol.getDocumentationComment(
      this.checker
    );
    const issues = getTypeIssues(
      memberSymbol.name,
      memberType,
      memberEvidence,
      declaration
    );
    const typeReference =
      materializeTypes && issues.length === 0
        ? this.handles.storeHandle(
            memberOrigin(ownerId, memberSymbol.name, 'read'),
            {kind: 'type', value: memberType}
          )
        : undefined;

    if (isMethod(memberSymbol, declaration)) {
      const [signature] = await memberType.getCallSignatures();
      const member: ClassMethod = {
        kind: 'method',
        name: memberSymbol.name,
      };
      if (description) {
        member.description = description;
      }
      if (inheritedFrom) {
        member.inheritedFrom = inheritedFrom;
      }
      const semantics: MemberSemantics = {
        memberName: memberSymbol.name,
        declaration: memberEvidence,
        ...(typeReference ? {type: typeReference} : {}),
      };
      if (signature) {
        if (materializeTypes) {
          semantics.signature = this.handles.storeHandle(
            memberOrigin(ownerId, memberSymbol.name, 'signature'),
            {kind: 'signature', value: signature}
          );
        }
        member.parameters = await collectParameters(
          this.checker,
          signature,
          declaration,
          issues,
          materializeTypes
        );
        const returnType =
          await this.checker.getReturnTypeOfSignature(signature);
        if (materializeTypes) {
          member.return = {
            type: {
              text: await this.checker.typeToString(returnType, declaration),
            },
          };
        }
        issues.push(
          ...getTypeIssues(
            memberSymbol.name,
            returnType,
            memberEvidence,
            declaration
          )
        );
      }
      return {member, semantics, issues};
    }

    const member: ClassField = {
      kind: 'field',
      name: memberSymbol.name,
    };
    if (materializeTypes) {
      member.type = {
        text: await this.checker.typeToString(memberType, declaration),
      };
    }
    if (description) {
      member.description = description;
    }
    if (inheritedFrom) {
      member.inheritedFrom = inheritedFrom;
    }
    const readonly = await this.checker.isReadonlySymbol(memberSymbol);
    if (readonly) {
      member.readonly = true;
    }

    const write = await resolveMemberWriteType(
      this.checker,
      memberSymbol,
      declaration,
      memberType,
      readonly
    );
    const sharesReadType =
      write?.type === memberType && write.declaration === declaration;
    const writeIssues =
      !write || sharesReadType
        ? []
        : getTypeIssues(
            memberSymbol.name,
            write.type,
            memberEvidence,
            write.declaration
          );
    issues.push(...writeIssues);
    const writeTypeReference =
      write &&
      materializeTypes &&
      (sharesReadType ? typeReference !== undefined : writeIssues.length === 0)
        ? this.handles.storeHandle(
            memberOrigin(ownerId, memberSymbol.name, 'write'),
            {kind: 'type', value: write.type}
          )
        : undefined;

    return {
      member,
      semantics: {
        memberName: memberSymbol.name,
        declaration: memberEvidence,
        ...(typeReference ? {type: typeReference} : {}),
        ...(writeTypeReference ? {writeType: writeTypeReference} : {}),
      },
      issues,
    };
  }
}
