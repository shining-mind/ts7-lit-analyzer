import {
  isCallExpression,
  isClassDeclaration,
  isEnumDeclaration,
  isExportDeclaration,
  isFunctionDeclaration,
  isIdentifier,
  isImportDeclaration,
  isInterfaceDeclaration,
  isModuleDeclaration,
  isNamedExports,
  isNamespaceExportDeclaration,
  isNamespaceExport,
  isParenthesizedExpression,
  isNamedImports,
  isPropertySignatureDeclaration,
  isTypeAliasDeclaration,
  isTypeReferenceNode,
  isVariableStatement,
  SyntaxKind,
  type Node,
  type SourceFile,
} from 'typescript/ast';
import {
  getModuleSpecifiers,
  type ModuleGraph,
  type ModuleDependency,
} from '../graph/module-graph.js';
import {lookup} from '../graph/lookup.js';
import {frameworkNodes} from '../strategies/abstract.js';
import {countWork} from '../work.js';
import {localExpression} from './implementation-edit.js';
import {valueCall, staticReceiver} from './implicit-calls.js';
import {
  declarationSurface,
  projectNames,
  type Names,
} from './declaration-surface.js';

// A global change can affect a value's type without affecting its identity.
// Follow the type through barrels, without treating every public symbol of
// an unrelated dependency as a read of the augmentation.

type Use =
  | {kind: 'star'}
  | {kind: 'namespace'; name: string}
  | {kind: 'export'; names: [string, string][]}
  | {kind: 'binding'; names: [string, string][] | 'all'};

function references(source: SourceFile) {
  const edges = new Map<string, Use[]>();
  const bindings = new Map<string, {specifier: string; name: string} | null>();
  function add(specifier: string, use: Use) {
    const items = edges.get(specifier) ?? [];
    items.push(use);
    edges.set(specifier, items);
  }
  for (const {text: specifier, node, sideEffectOnly} of getModuleSpecifiers(
    source
  )) {
    if (sideEffectOnly) continue;
    const owner = node.parent;
    if (owner && isExportDeclaration(owner)) {
      const clause = owner.exportClause;
      if (!clause) {
        add(specifier, {kind: 'star'});
        continue;
      }
      if (isNamespaceExport(clause)) {
        add(specifier, {kind: 'namespace', name: clause.name.text});
        continue;
      }
      if (isNamedExports(clause)) {
        const names: [string, string][] = [];
        for (const entry of clause.elements)
          names.push([
            (entry.propertyName ?? entry.name).text,
            entry.name.text,
          ]);
        add(specifier, {kind: 'export', names});
        continue;
      }
    }
    const clause =
      owner && isImportDeclaration(owner) ? owner.importClause : undefined;
    if (
      clause &&
      (!clause.namedBindings || isNamedImports(clause.namedBindings))
    ) {
      const names: [string, string][] = [];
      if (clause.name) names.push(['default', clause.name.text]);
      for (const entry of clause.namedBindings?.elements ?? []) {
        names.push([(entry.propertyName ?? entry.name).text, entry.name.text]);
      }
      for (const [name, local] of names)
        bindings.set(local, bindings.has(local) ? null : {specifier, name});
      add(specifier, {kind: 'binding', names});
    } else add(specifier, {kind: 'binding', names: 'all'});
  }
  return {edges, bindings};
}

// Any declaration may depend on a local alias. Include all declaration
// names. Only explicit forwarding can restrict which names cross a barrel.
function declaredNames(file: SourceFile, constructors = false): Names {
  if (!file.isDeclarationFile && !constructors) return 'all';
  const names = new Set(['default']);
  for (const node of file.statements) {
    if (isImportDeclaration(node)) continue;
    if (isExportDeclaration(node) && node.moduleSpecifier) continue;
    if (
      isExportDeclaration(node) &&
      node.exportClause &&
      isNamedExports(node.exportClause)
    ) {
      for (const part of node.exportClause.elements) names.add(part.name.text);
    } else if (isVariableStatement(node)) {
      for (const item of node.declarationList.declarations) {
        if (!isIdentifier(item.name)) return 'all';
        names.add(item.name.text);
      }
    } else if (
      (isClassDeclaration(node) ||
        isInterfaceDeclaration(node) ||
        isFunctionDeclaration(node) ||
        isTypeAliasDeclaration(node) ||
        isEnumDeclaration(node)) &&
      node.name
    ) {
      if (!constructors || !isClassDeclaration(node)) names.add(node.name.text);
    } else if (isModuleDeclaration(node)) {
      if (isIdentifier(node.name)) names.add(node.name.text);
    } else return 'all';
  }
  return names;
}

// lib.dom declares ElementTagNameMap as an intersection containing
// HTMLElementTagNameMap. Both spellings can expose an augmentation.
const tagMaps = new Set(['HTMLElementTagNameMap', 'ElementTagNameMap']);

function readsTagMap(source: SourceFile) {
  if (
    !source.text.includes('ElementTagNameMap') &&
    !source.text.includes('\\u')
  )
    return false;
  function reads(node: Node): true | undefined {
    if (
      isIdentifier(node) &&
      tagMaps.has(node.text) &&
      (!isInterfaceDeclaration(node.parent) || node.parent.name !== node)
    )
      return true;
    return node.forEachChild(reads);
  }
  return !!reads(source);
}

export function signatureReads(source: SourceFile) {
  const {calls, instantiations} = frameworkNodes(source);
  // Both calling a function and specializing its generic signature
  // can select a mapped overload without naming the interface.
  const uses = calls.filter(valueCall);
  const specialized =
    instantiations?.some((node) => !localExpression(node)) ?? false;
  const implicit = !!uses.length || specialized;
  const direct = readsTagMap(source);
  const reads = direct || implicit;
  const candidate =
    !source.isDeclarationFile &&
    !direct &&
    !specialized &&
    implicit &&
    uses.every(staticReceiver);
  return {reads, implicit, candidate};
}

export function signatureInputs(source: SourceFile) {
  const {classes, interfaces} = frameworkNodes(source);
  const {edges, bindings} = references(source);
  const bases = new Map<string, Set<string>>();
  let dynamic = false;
  const localClasses = new Set(
    classes.flatMap((node) => node.name?.text ?? [])
  );
  function reference(node: Node): void {
    if (isParenthesizedExpression(node)) return reference(node.expression);
    if (isCallExpression(node)) {
      // e.g. extends factory(ImportedBase). The factory and its arguments
      // are dependencies, not every call inside the resulting class.
      reference(node.expression);
      for (const value of node.arguments) reference(value);
      if (node.typeArguments?.length) dynamic = true;
      return;
    }
    if (!isIdentifier(node)) {
      dynamic = true;
      return;
    }
    const dependency = bindings.get(node.text);
    if (dependency) {
      const names = bases.get(dependency.specifier) ?? new Set<string>();
      names.add(dependency.name);
      bases.set(dependency.specifier, names);
    } else if (
      dependency === null ||
      (!localClasses.has(node.text) && node.text !== 'HTMLElement')
    )
      dynamic = true;
  }
  for (const node of classes) {
    for (const clause of node.heritageClauses ?? []) {
      if (clause.token !== SyntaxKind.ExtendsKeyword) continue;
      for (const type of clause.types) {
        const base = isTypeReferenceNode(type)
          ? type.typeName
          : type.expression;
        // A generic constructor can return its argument as the instance,
        // even when the constructor itself has a stable declaration.
        if (type.typeArguments?.length) {
          dynamic = true;
        }
        reference(base);
      }
    }
  }
  for (const node of interfaces) {
    if (node.name.text !== 'HTMLElementTagNameMap') continue;
    for (const item of node.members) {
      if (
        isPropertySignatureDeclaration(item) &&
        item.type &&
        isTypeReferenceNode(item.type) &&
        !item.type.typeArguments?.length &&
        isIdentifier(item.type.typeName)
      )
        reference(item.type.typeName);
      else dynamic = true;
    }
  }
  return {
    edges,
    ...signatureReads(source),
    exportsGlobal: source.statements.some(isNamespaceExportDeclaration),
    surface: declarationSurface(source),
    bases,
    dynamic,
    exports: declaredNames(source),
    constructors: declaredNames(source, true),
    merges: source.statements.some(
      (statement) =>
        isModuleDeclaration(statement) && !isIdentifier(statement.name)
    ),
  };
}

export type SignatureInputs = ReturnType<typeof signatureInputs>;
export interface SignatureUsers {
  records: Set<string>;
  exposed: Set<string>;
  structure: Set<string>;
  publishes: Set<string>;
}

function consume(
  file: SignatureInputs,
  incoming: readonly ModuleDependency[],
  names: Names
) {
  let own: Names = new Set<string>();
  let base = false;
  let forwarded: Names = new Set<string>();
  // The graph links canonical endpoints. Local syntax groups all uses
  // of a specifier, including both names and forwarding declarations.
  const specifiers = new Set<string>();
  for (const edge of incoming) {
    if (edge.sideEffectOnly || specifiers.has(edge.moduleSpecifier)) continue;
    const specifier = edge.moduleSpecifier;
    specifiers.add(specifier);
    for (const use of file.edges.get(specifier) ?? []) {
      if (use.kind === 'binding') {
        if (use.names === 'all') own = 'all';
        else if (own !== 'all')
          for (const [from, to] of use.names) {
            if (names === 'all' || names.has(from)) own.add(to);
          }
        const heritage = file.bases.get(specifier);
        if (heritage && (names === 'all' || !names.isDisjointFrom(heritage)))
          base = true;
      } else if (use.kind === 'namespace') {
        if (forwarded !== 'all') forwarded.add(use.name);
      } else if (use.kind === 'star') {
        if (names === 'all') forwarded = 'all';
        else if (forwarded !== 'all')
          for (const name of names) forwarded.add(name);
      } else if (forwarded !== 'all') {
        for (const [from, to] of use.names)
          if (names === 'all' || names.has(from)) forwarded.add(to);
      }
    }
  }
  return {own, base, forwarded};
}

// Each propagation owns its sets. Merge names in place so the nth export
// through a barrel does not copy the preceding n-1 names.
function merge(target: Map<string, Names>, file: string, names: Names) {
  const previous = target.get(file);
  if (previous === 'all') return false;
  if (names === 'all') {
    target.set(file, 'all');
    return true;
  }
  if (!names.size) return false;
  if (!previous) {
    target.set(file, new Set(names));
    return true;
  }
  const size = previous.size;
  for (const name of names) previous.add(name);
  return size !== previous.size;
}

/** Compute once per binding layout. No checker objects survive a lease. */
export function signatureUsers(
  graph: ModuleGraph,
  inputs: ReadonlyMap<string, SignatureInputs>
): SignatureUsers {
  const index = lookup(graph);
  const users: SignatureUsers = {
    records: new Set(),
    exposed: new Set(),
    structure: new Set(),
    publishes: new Set(),
  };
  // A method's inferred return can change while its declaring class
  // remains the same constructor. Track the two projections separately.
  propagate(false);
  propagate(true);
  return users;
  function propagate(constructors: boolean) {
    const visited = new Map<string, Names>();
    const queue = new Set<string>();
    const exported = new Map<string, Names>();
    function forward(file: string, names: Names) {
      if (!merge(exported, file, names)) return;
      queue.add(file);
      // A pure re-export has no local member to retire. It still carries
      // the changed type to external readers and UMD namespace consumers.
      if (!constructors) {
        users.exposed.add(file);
        if (inputs.get(file)?.exportsGlobal) users.publishes.add(file);
      }
    }
    function include(file: string, facts: SignatureInputs, inputs: Names) {
      if (!merge(visited, file, inputs)) return;
      if (!constructors) users.records.add(file);
      // A computed base such as Holder.Base can read a static field even
      // if Holder itself is still the exact same class declaration.
      if (facts.dynamic || facts.merges) users.structure.add(file);
      const projection = projectNames(
        facts.surface,
        inputs,
        constructors && !users.structure.has(file)
          ? facts.constructors
          : facts.exports
      );
      if (projection.publishes) users.publishes.add(file);
      forward(file, projection.names);
    }
    for (const [file, facts] of inputs)
      if (facts.reads) include(file, facts, facts.implicit ? 'all' : tagMaps);
    for (const origin of queue) {
      queue.delete(origin);
      countWork('signatureSources');
      for (const [name, edges] of index.incoming.get(origin) ?? []) {
        const file = inputs.get(name);
        if (!file || !index.bindings.get(origin)?.has(name)) continue;
        countWork('signatureEdges', edges.length);
        const use = consume(file, edges, exported.get(origin)!);
        if (use.own === 'all' || use.own.size) include(name, file, use.own);
        if (constructors && use.base && !users.structure.has(name)) {
          users.structure.add(name);
          forward(name, file.exports);
        }
        forward(name, use.forwarded);
      }
    }
  }
}
