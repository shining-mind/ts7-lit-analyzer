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
import {
  isClassDeclaration,
  isClassExpression,
  isGetAccessorDeclaration,
  isSetAccessorDeclaration,
  SyntaxKind,
  type Declaration,
  type PathKey,
} from 'typescript/ast';

import {readProgramSource, countWork} from '../work.js';
import {mapInBatches} from '../batches.js';
import {AnalysisCapability} from '../contracts.js';
import type {
  AnalysisIssue,
  DeclarationEvidence,
  MemberSemantics,
  ProjectIdentity,
  WebComponentRecord,
} from '../contracts.js';
import type {ClassTargets, ClassTarget} from './class-targets.js';
import {createDeclarationSelector} from './declaration.js';
import {resolveMemberWriteType} from './member-types.js';
import {
  collectParameters,
  displayType,
  createDeclarationEvidence,
  getInheritedFrom,
  getTypeIssues,
  isMethod,
  isPrivateOrProtected,
  memberOrigin,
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

  private readonly targets: ClassTargets;
  private readonly selectDeclaration = createDeclarationSelector();
  private readonly defaultLibraries = new Map<PathKey, Promise<boolean>>();

  constructor(context: CollectionContext, targets: ClassTargets) {
    this.targets = targets;
    this.program = context.program;
    this.checker = context.checker;
    this.project = context.project;
    this.handles = context.handles;
  }

  async collectSourceFile(
    fileName: string,
    options?: CollectSourceFileOptions
  ): Promise<WebComponentRecord[]> {
    const targets = await this.exportedClasses([fileName], options?.candidates);
    return mapInBatches(targets, 8, (target) =>
      this.collectClass(target, options?.materializeTypes ?? true)
    );
  }

  /** Resolve names and aliases before scheduling the more expensive member reads. */
  async exportedClasses(
    fileNames: readonly string[],
    candidates?: ReadonlySet<string>
  ) {
    return this.mapExports(fileNames, async (fileName, symbol, classSymbol) => {
      const target = await this.targets.fromSymbol(
        symbol,
        classSymbol,
        candidates
      );
      return target ? {...target, fileName} : undefined;
    });
  }

  /** Keep names only. A matching exported symbol still needs verified
   * class semantics before its evidence can be attached to a record. */
  async exportedDeclarations(
    fileNames: readonly string[],
    declaration: (id: string) => DeclarationEvidence | undefined
  ) {
    return this.mapExports(fileNames, async (fileName, symbol, classSymbol) => {
      const exported = await this.targets.exportEvidence(symbol, classSymbol);
      if (!exported) return;
      const {declarationEvidence: evidence} = exported;
      const owner = declaration(evidence.id);
      if (!owner) return;
      // Preserve the full constructor check for merged declarations or
      // name collisions when the export points at another declaration.
      if (
        (owner.range.start !== evidence.range.start ||
          owner.range.end !== evidence.range.end) &&
        !(await this.targets.fromSymbol(symbol, classSymbol))
      )
        return;
      return {fileName, declarationEvidence: evidence};
    });
  }

  private async mapExports<T extends object>(
    fileNames: readonly string[],
    collect: (
      file: string,
      symbol: Symbol,
      target: Symbol
    ) => Promise<T | undefined>
  ) {
    const files = await mapInBatches(fileNames, 64, (file) =>
      readProgramSource(this.program, file)
    );
    const present = fileNames.filter((_, i) => files[i]);
    const symbols: (Symbol | undefined)[] = [];
    for (let i = 0; i < present.length; i += 128) {
      symbols.push(
        ...(await this.checker.getSymbolOfSourceFile(present.slice(i, i + 128)))
      );
    }
    const groups = await mapInBatches(symbols, 128, async (moduleSymbol, i) => {
      if (!moduleSymbol) return [];
      const exports = await this.checker.getExportsOfModule(moduleSymbol);
      return exports.map((symbol) => ({fileName: present[i], symbol}));
    });

    const targets = await mapInBatches(
      groups.flat(),
      128,
      async ({fileName, symbol}) => {
        const classSymbol =
          symbol.flags & SymbolFlags.Alias
            ? await this.checker.getAliasedSymbol(symbol)
            : symbol;
        return collect(fileName, symbol, classSymbol);
      }
    );

    return targets.filter((target) => target !== undefined);
  }

  async memberOrder(evidence: DeclarationEvidence) {
    countWork('memberOrderChecks');
    const target = await this.targets.fromEvidence(evidence);
    return (
      target &&
      (await target.instanceType.getProperties()).map((symbol) => symbol.name)
    );
  }

  async collectClassSemantics(
    evidence: DeclarationEvidence,
    materializeTypes: boolean
  ): Promise<WebComponentRecord | undefined> {
    const target = await this.targets.fromEvidence(evidence);
    return target ? this.collectClass(target, materializeTypes) : undefined;
  }

  async collectClass(
    {
      classSymbol,
      className,
      classDeclaration,
      instanceType,
      declarationEvidence,
    }: ClassTarget,
    materializeTypes: boolean
  ): Promise<WebComponentRecord> {
    countWork('classCollections');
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

    const symbols = await instanceType.getProperties();
    const collectedMembers = await mapInBatches(symbols, 64, (symbol) =>
      this.collectMember(
        symbol,
        declarationEvidence.id,
        className,
        materializeTypes
      )
    );

    for (const collected of collectedMembers) {
      if (collected) {
        declaration.members?.push(collected.member);
        members.push(collected.semantics);
        issues.push(...collected.issues);
      }
    }

    // A standalone TS class can close its field inventory. Merges,
    // inheritance and computed declarations need additional dependency proof.
    const source = classDeclaration.getSourceFile();
    const isClass =
      isClassDeclaration(classDeclaration) ||
      isClassExpression(classDeclaration);
    const exhaustive =
      isClass &&
      /\.[cm]?tsx?$/.test(source.fileName) &&
      !source.isDeclarationFile &&
      classSymbol.declarations.length === 1 &&
      !classDeclaration.heritageClauses?.length &&
      !classDeclaration.modifiers?.some(
        ({kind}) => kind === SyntaxKind.Decorator
      ) &&
      !classDeclaration.members.some((member) =>
        member.forEachChild((node) =>
          node.kind === SyntaxKind.ComputedPropertyName ? true : undefined
        )
      ) &&
      symbols.every(({declarations}) => declarations.length > 0) &&
      !instanceType.isErrorType() &&
      !issues.length;

    return {
      declaration,
      declarationEvidence: {...declarationEvidence},
      project: this.project,
      registrations: [],
      members,
      ...(isClass && classDeclaration.typeParameters?.length
        ? {hasTypeParameters: true}
        : {}),
      ...(exhaustive && {
        publicFields:
          declaration.members
            ?.filter(({kind}) => kind === 'field')
            .map(({name}) => name) ?? [],
      }),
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
    if (await this.onlyDefaultLibrary(baseSymbol))
      return {name: baseSymbol.name};
    const baseDeclaration = await this.selectDeclaration(baseSymbol);
    if (!baseDeclaration) {
      return {name: baseSymbol.name};
    }
    const sourceFile = baseDeclaration.getSourceFile();
    if (await this.isDefaultLibrary(sourceFile.path)) {
      return {name: baseSymbol.name};
    }
    return {name: baseSymbol.name, module: sourceFile.fileName};
  }

  /** Share the verdict across prefiltering and authoritative declaration checks. */
  private isDefaultLibrary(path: PathKey): Promise<boolean> {
    const cached = this.defaultLibraries.get(path);
    if (cached) return cached;

    countWork('metadataByPath');
    const pending = this.program
      .getSourceFileMetadataByPath(path)
      .then((metadata) => metadata?.isDefaultLibrary === true);

    this.defaultLibraries.set(path, pending);
    pending.catch(() => this.defaultLibraries.delete(path));
    return pending;
  }

  /**
   * Avoid loading the DOM library AST for inherited members. Mixed declarations
   * still require normal selection before checking the winning file.
   */
  private async onlyDefaultLibrary(symbol: Symbol): Promise<boolean> {
    const handles = symbol.declarations;
    if (!handles.length) return false;
    const path = handles[0].path;
    if (
      (symbol.valueDeclaration && symbol.valueDeclaration.path !== path) ||
      handles.some((handle) => handle.path !== path)
    ) {
      return false;
    }

    return this.isDefaultLibrary(path);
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
    if (await this.onlyDefaultLibrary(memberSymbol)) return undefined;
    let declaration = await this.selectDeclaration(memberSymbol);
    if (!declaration || memberSymbol.name.startsWith('#')) {
      return undefined;
    }

    const sourceFile = declaration.getSourceFile();
    if (await this.isDefaultLibrary(sourceFile.path)) {
      return undefined;
    }

    if (isPrivateOrProtected(declaration)) {
      if (!isSetAccessorDeclaration(declaration)) {
        return undefined;
      }

      declaration = await publicGetter(memberSymbol, declaration);
      if (!declaration) {
        return undefined;
      }
    }

    const inheritedFrom = getInheritedFrom(declaration, ownerId);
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
              text: await displayType(this.checker, returnType, declaration),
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
        text: await displayType(this.checker, memberType, declaration),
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

/** The first declaration may be a restricted setter. Keep the paired
 * getter without granting access to the setter. */
async function publicGetter(symbol: Symbol, declaration: Declaration) {
  const owner = declaration.parent;
  for (const handle of symbol.declarations) {
    if (isGetAccessorDeclaration.Handle(handle)) {
      const getter = await handle.resolve();
      if (getter?.parent === owner && !isPrivateOrProtected(getter)) {
        return getter;
      }
    }
  }

  return undefined;
}
