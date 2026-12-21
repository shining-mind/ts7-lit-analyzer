import type {
  Attribute,
  CustomElementField,
  Event,
} from 'custom-elements-manifest';
import {SymbolFlags, TypeFlags} from 'typescript/async';
import {bundledClass, installedClassName} from '../recovery/bundled-class.js';
import type {
  Checker,
  IntersectionType,
  Program,
  Symbol,
  Type,
} from 'typescript/async';
import {
  isCallExpression,
  isExpressionWithTypeArguments,
  isHeritageClause,
  isTypeQueryNode,
  isImportTypeNode,
  isClassDeclaration,
  isClassExpression,
  isIdentifier,
  isVariableDeclaration,
  isExpressionStatement,
  isBinaryExpression,
  isVariableStatement,
  isInterfaceDeclaration,
  type VariableDeclaration,
  type InterfaceDeclaration,
  SyntaxKind,
  type CallExpression,
  type ClassDeclaration,
  type ClassExpression,
  type Expression,
  type GetAccessorDeclaration,
  type SetAccessorDeclaration,
  type MethodDeclaration,
  type Node,
  type PropertyDeclaration,
  type SourceFile,
} from 'typescript/ast';

import type {
  AnalysisIssue,
  DeclarationEvidence,
  FrameworkName,
  MemberConfiguration,
  RegistrationEvidence,
  SourceRange,
} from '../contracts.js';

export type {FrameworkName} from '../contracts.js';
export type ClassLikeDeclaration = ClassDeclaration | ClassExpression;

export type FrameworkEvidenceKind =
  | 'framework'
  | 'registration'
  | 'tag-name-map'
  | 'observed-attribute'
  | 'event'
  | 'custom-element-decorator'
  | 'reactive-decorator'
  | 'compiled-decorator'
  | 'static-reactive-properties';

export interface FrameworkEvidence {
  kind: FrameworkEvidenceKind;
  strategy: FrameworkName;
  fileName: string;
  range: SourceRange;
  memberName?: string;
  attributeName?: string;
}

export type ConfigurationWrite =
  | {kind: 'member'; configuration: MemberConfiguration}
  | {kind: 'map'}
  | {kind: 'inherit'}
  | {kind: 'unknown'; fileName: string; range: SourceRange};

export interface ComponentFrameworkFragment {
  declaration: DeclarationEvidence;
  frameworks: FrameworkName[];
  registrations: RegistrationEvidence[];
  attributes: Attribute[];
  members: CustomElementField[];
  events: Event[];
  evidence: FrameworkEvidence[];
  configurationWrites?: ConfigurationWrite[];
  memberConfigurations?: MemberConfiguration[];
  independent?: Pick<
    ComponentFrameworkFragment,
    'attributes' | 'members' | 'issues'
  >;
  issues: AnalysisIssue[];
}

export interface ImportedRegistration {
  specifier: string;
  name: string;
}

export interface RegistrationSite {
  id: string;
  evidence: RegistrationEvidence;
  binding?: ImportedRegistration;
}

export interface FrameworkStrategyContext {
  bindings?:
    | {
        provide(file: string, kind: string, symbol: Symbol): void;
        matches(kind: string, symbol: Symbol): boolean;
      }
    | undefined;
  selectedFiles?: ReadonlySet<string> | undefined;
  indexedFiles?: Pick<ReadonlySet<string>, 'has'>;
  screening?: {files: ReadonlySet<string>; all: readonly string[]};
  registrationTarget?: (
    file: string,
    from: string,
    registration?: RegistrationSite
  ) => void;
  retainRegistration?: (
    binding: ImportedRegistration,
    evidence: RegistrationEvidence
  ) => boolean;
  supplementary?: boolean;
  /** Installed call inputs independently verified against declarations. */
  verifiedBases?: ReadonlyMap<string, string>;
  installedHeritage?: import('../recovery/heritage.js').InstalledHeritage;
  readSupplement?: (file: string, specifier: string) => string | undefined;
  rejectSupplement?: (id: string, reason: 'identity' | 'incomplete') => void;
  canInheritSupplement?: (id: string) => boolean;
  recovery?: import('../recovery/recovery.js').Recovery;
  program: Program;
  checker: Checker;
  sourceFiles: readonly SourceFile[];
}

export interface FrameworkStrategy {
  readonly name: FrameworkName;
  isFrameworkModule?(specifier: string): boolean;
  /** Bundled metadata that cannot be treated as unrelated static data.
   * Direct writes are collected on the exported binding by the strategy. */
  staticConfiguration?(name: string): 'direct' | 'unsupported' | undefined;
  /** Can this input supply local member configuration evidence? */
  mayConfigureMembers?(source: SourceFile): boolean;
  /** Syntactic screen shared by discovery and implementation-only edits. */
  isCandidateCall(call: CallExpression): boolean;
  index(
    context: FrameworkStrategyContext
  ): Promise<readonly ComponentFrameworkFragment[]>;
  collect(
    context: FrameworkStrategyContext
  ): Promise<readonly ComponentFrameworkFragment[]>;
}

export interface MutableFragment extends ComponentFrameworkFragment {}

export async function resolveClassExpression(
  checker: Checker,
  expression: Expression,
  supplementary: boolean
) {
  if (!isIdentifier(expression)) return;
  if (!supplementary) {
    const target = await referencedSymbol(checker, expression);
    return target ? classFromSymbol(target) : undefined;
  }
  const symbol = await checker.getSymbolAtLocation(expression);
  if (!symbol) return;
  // Imported targets can name a class, never the local bundle variable.
  if (symbol.flags & SymbolFlags.Alias)
    return classFromSymbol(await checker.getAliasedSymbol(symbol));
  if (
    symbol.declarations.length !== 1 ||
    symbol.declarations[0].kind !== SyntaxKind.VariableDeclaration
  )
    return classFromSymbol(symbol);
  const variable = await symbol.declarations[0].resolve();
  if (
    !variable ||
    !isVariableDeclaration(variable) ||
    variable.getSourceFile() !== expression.getSourceFile() ||
    !isIdentifier(variable.name) ||
    variable.name.text !== expression.text ||
    variable.end > expression.pos
  )
    return;
  return bundledClass(variable);
}

export async function classFromSymbol(
  symbol: Symbol
): Promise<ClassDeclaration | undefined> {
  for (const handle of symbol.declarations) {
    const declaration = await handle.resolve();
    if (declaration && isClassDeclaration(declaration)) {
      return declaration;
    }
  }
  return undefined;
}

// Index and full scans share work only inside a single checker. A source
// node alone is not a cache key: TS7 can reuse syntax across snapshots.
export function perChecker<Key extends object, Value>(
  read: (checker: Checker, key: Key) => Promise<Value>
) {
  const snapshots = new WeakMap<Checker, WeakMap<Key, Promise<Value>>>();
  return (checker: Checker, key: Key): Promise<Value> => {
    let cache = snapshots.get(checker);
    if (!cache) {
      cache = new WeakMap();
      snapshots.set(checker, cache);
    }
    const cached = cache.get(key);
    if (cached) return cached;
    const pending = read(checker, key);
    cache.set(key, pending);
    pending.catch(() => cache.delete(key));
    return pending;
  };
}

export const referencedSymbol = perChecker(async (checker, node: Node) => {
  const symbol = await checker.getSymbolAtLocation(node);
  return symbol && (symbol.flags & SymbolFlags.Alias) !== 0
    ? checker.getAliasedSymbol(symbol)
    : symbol;
});

export const frameworkClassSymbol = perChecker(
  (checker, declaration: ClassLikeDeclaration) =>
    checker.getSymbolOfDeclaration(declaration)
);

export const frameworkInstanceType = perChecker(
  async (checker, declaration: ClassLikeDeclaration) =>
    instanceOfSymbol(checker, await frameworkClassSymbol(checker, declaration))
);

// Explicit base-documentation invalidation requires a fresh lookup.
export async function getInstanceType(
  checker: Checker,
  declaration: ClassLikeDeclaration
): Promise<Type | undefined> {
  return instanceOfSymbol(
    checker,
    await checker.getSymbolOfDeclaration(declaration)
  );
}

async function instanceOfSymbol(
  checker: Checker,
  symbol: Symbol
): Promise<Type | undefined> {
  const classType = await checker.getTypeOfSymbol(symbol);
  const signature = (await classType.getConstructSignatures())[0];
  return signature ? checker.getReturnTypeOfSignature(signature) : undefined;
}

export async function inheritsFrom(
  checker: Checker,
  type: Type,
  predicate: (symbol: Symbol) => boolean
): Promise<boolean> {
  const visited = new Set<number>();
  async function visit(current: Type): Promise<boolean> {
    if (visited.has(current.id)) {
      return false;
    }
    visited.add(current.id);
    for (const base of await frameworkBases(checker, current)) {
      const symbol = await base.getSymbol();
      if (symbol && predicate(symbol)) {
        return true;
      }
      if (await visit(base)) {
        return true;
      }
    }
    return false;
  }
  return visit(type);
}

const frameworkBases = perChecker(getCheckerBaseTypes);

async function getCheckerBaseTypes(
  checker: Checker,
  type: Type
): Promise<readonly Type[]> {
  if (type.flags & TypeFlags.Intersection) {
    return (type as IntersectionType).getTypes();
  }
  const direct = await type.getBaseTypes();
  if (direct && direct.length > 0) {
    return direct;
  }
  const symbol = await type.getSymbol();
  if (!symbol) {
    return [];
  }
  const bases: Type[] = [];
  for (const handle of symbol.declarations) {
    if (
      handle.kind !== SyntaxKind.ClassDeclaration &&
      handle.kind !== SyntaxKind.ClassExpression
    )
      continue;
    const declaration = await handle.resolve();
    if (
      !declaration ||
      (!isClassDeclaration(declaration) && !isClassExpression(declaration))
    ) {
      continue;
    }
    for (const heritage of declaration.heritageClauses ?? []) {
      if (heritage.token !== SyntaxKind.ExtendsKeyword) {
        continue;
      }
      for (const heritageType of heritage.types) {
        let call: CallExpression | undefined;
        function findCall(node: Node): void {
          if (isCallExpression(node)) {
            call = node;
          } else {
            node.forEachChild(findCall);
          }
        }
        findCall(heritageType);
        const heritageValue = await checker.getTypeAtLocation(
          call ?? heritageType
        );
        if (call) {
          const [signature] = await heritageValue.getConstructSignatures();
          if (signature) {
            bases.push(await checker.getReturnTypeOfSignature(signature));
          }
        } else {
          bases.push(heritageValue);
        }
      }
    }
  }
  return bases;
}

interface FrameworkNodes {
  classes: ClassLikeDeclaration[];
  calls: CallExpression[];
  instantiations?: Node[];
  variables: VariableDeclaration[];
  interfaces: InterfaceDeclaration[];
}

// Native source objects are immutable. Never cache resolved symbols here.
const syntax = new WeakMap<SourceFile, FrameworkNodes>();

export function strategyNodes(context: FrameworkStrategyContext) {
  return context.sourceFiles.map((file) => {
    if (!context.supplementary) return frameworkNodes(file);
    const nodes: FrameworkNodes = {
      classes: [],
      calls: [],
      variables: [],
      interfaces: [],
    };
    for (const statement of file.statements) {
      if (isClassDeclaration(statement)) nodes.classes.push(statement);
      if (isVariableStatement(statement)) {
        for (const variable of statement.declarationList.declarations) {
          nodes.variables.push(variable);
          const declaration = bundledClass(variable);
          if (
            declaration &&
            isIdentifier(variable.name) &&
            (!declaration.name || declaration.name.text === variable.name.text)
          )
            nodes.classes.push(declaration);
        }
      }
      if (!isExpressionStatement(statement)) continue;
      const expression = statement.expression;
      const call =
        isBinaryExpression(expression) &&
        expression.operatorToken.kind === SyntaxKind.EqualsToken &&
        isIdentifier(expression.left)
          ? expression.right
          : expression;
      if (isCallExpression(call)) nodes.calls.push(call);
    }
    return nodes;
  });
}

/** The same syntax supplies registration visitors and framework discovery. */
export function sourceCalls(file: SourceFile): readonly CallExpression[] {
  return frameworkNodes(file).calls;
}

export function frameworkNodes(file: SourceFile): FrameworkNodes {
  const cached = syntax.get(file);
  if (cached) return cached;
  const nodes: FrameworkNodes = {
    classes: [],
    calls: [],
    variables: [],
    interfaces: [],
  };

  function visit(node: Node): void {
    if (isClassDeclaration(node) || isClassExpression(node))
      nodes.classes.push(node);
    else if (isCallExpression(node)) nodes.calls.push(node);
    else if (
      (isTypeQueryNode(node) ||
        (isImportTypeNode(node) && node.isTypeOf) ||
        (isExpressionWithTypeArguments(node) &&
          !isHeritageClause(node.parent))) &&
      node.typeArguments?.length
    )
      (nodes.instantiations ??= []).push(node);
    else if (isVariableDeclaration(node)) nodes.variables.push(node);
    else if (isInterfaceDeclaration(node)) nodes.interfaces.push(node);
    node.forEachChild(visit);
  }

  visit(file);
  syntax.set(file, nodes);
  return nodes;
}

export function getOrCreateFragment(
  fragments: Map<string, MutableFragment>,
  declaration: ClassLikeDeclaration,
  supplementary = false
): MutableFragment {
  const evidence = declarationEvidence(declaration, supplementary);
  const existing = fragments.get(evidence.id);
  if (existing) {
    return existing;
  }
  const fragment = createFragment(evidence);
  fragments.set(evidence.id, fragment);
  return fragment;
}

export function createFragment(evidence: DeclarationEvidence): MutableFragment {
  return {
    declaration: evidence,
    frameworks: [],
    registrations: [],
    attributes: [],
    members: [],
    events: [],
    evidence: [],
    issues: [],
  };
}

export function declarationEvidence(
  declaration: ClassLikeDeclaration,
  supplementary = false
): DeclarationEvidence {
  const name = supplementary
    ? installedClassName(declaration)
    : declaration.name;
  const sourceFile = declaration.getSourceFile();
  return {
    id: declarationId(declaration, name?.text ?? 'default'),
    fileName: sourceFile.fileName,
    range: sourceRange(declaration),
    ...(name
      ? {
          exportName: name.text,
          identifierRange: sourceRange(name),
        }
      : {}),
  };
}

export function declarationId(node: Node, name: string): string {
  return `${node.getSourceFile().fileName}#${name}`;
}

export function addFramework(
  fragment: MutableFragment,
  framework: FrameworkName,
  declaration: ClassLikeDeclaration
): void {
  addUnique(fragment.frameworks, framework);
  addUnique(fragment.evidence, {
    kind: 'framework',
    strategy: framework,
    fileName: declaration.getSourceFile().fileName,
    range: sourceRange(declaration),
  });
}

export function addUnique<T>(items: T[], value: T): void {
  const serialized = JSON.stringify(value);
  if (!items.some((item) => JSON.stringify(item) === serialized)) {
    items.push(value);
  }
}

export function sourceRange(node: Node): SourceRange {
  const sourceFile = node.getSourceFile();
  return {start: node.getStart(sourceFile), end: node.end};
}

export function isStatic(
  node:
    | PropertyDeclaration
    | GetAccessorDeclaration
    | SetAccessorDeclaration
    | MethodDeclaration
): boolean {
  return (
    node.modifiers?.some(
      (modifier) => modifier.kind === SyntaxKind.StaticKeyword
    ) ?? false
  );
}

export function mergeFragment(
  target: ComponentFrameworkFragment,
  source: ComponentFrameworkFragment
): void {
  if (source.configurationWrites) {
    (target.configurationWrites ??= []).push(...source.configurationWrites);
  }

  for (const framework of source.frameworks) {
    addUnique(target.frameworks, framework);
  }
  for (const registration of source.registrations) {
    addUnique(target.registrations, registration);
  }
  for (const attribute of source.attributes) {
    addUnique(target.attributes, attribute);
  }
  for (const member of source.members) {
    addUnique(target.members, member);
  }
  for (const event of source.events) {
    addUnique(target.events, event);
  }
  for (const evidence of source.evidence) {
    addUnique(target.evidence, evidence);
  }
  for (const issue of source.issues) {
    addUnique(target.issues, issue);
  }
}
