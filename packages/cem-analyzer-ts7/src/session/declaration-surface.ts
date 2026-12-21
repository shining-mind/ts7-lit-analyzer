import {
  isClassDeclaration,
  isEnumDeclaration,
  isExportDeclaration,
  isExportAssignment,
  isFunctionDeclaration,
  isImportDeclaration,
  isInterfaceDeclaration,
  isIdentifier,
  isModuleDeclaration,
  isNamedExports,
  isTypeAliasDeclaration,
  isVariableStatement,
  isTypeParameterDeclaration,
  isExternalModule,
  SyntaxKind,
  type Node,
  type SourceFile,
} from 'typescript/ast';

export type Names = Set<string> | 'all';
export interface Surface {
  dependents: Map<string, Set<string>>;
  global: Set<string>;
}

// Project through declaration signatures by local name. A lexical collision
// only adds work. Never use this projection to resolve a symbol or a type.
export function declarationSurface(source: SourceFile): Surface | undefined {
  if (!source.isDeclarationFile || !isExternalModule(source)) return;
  const dependents = new Map<string, Set<string>>();
  const global = new Set<string>();
  function link(from: string, to: string) {
    const users = dependents.get(from) ?? new Set();
    users.add(to);
    dependents.set(from, users);
  }
  function collect(node: Node, target?: string) {
    if (isIdentifier(node)) {
      // A namespace, interface or type parameter name introduces a
      // binding. Empty declarations introduce no dependency on a value.
      const owner = node.parent;
      if (
        owner &&
        (isModuleDeclaration(owner) ||
          isInterfaceDeclaration(owner) ||
          isTypeParameterDeclaration(owner)) &&
        owner.name === node
      )
        return;
      if (!target) global.add(node.text);
      else if (node.text !== target) link(node.text, target);
    }
    node.forEachChild((child) => collect(child, target));
  }
  for (const statement of source.statements) {
    if (isImportDeclaration(statement)) continue;
    if (isExportDeclaration(statement)) {
      if (statement.moduleSpecifier) continue;
      if (!statement.exportClause || !isNamedExports(statement.exportClause))
        return;
      for (const entry of statement.exportClause.elements)
        link((entry.propertyName ?? entry.name).text, entry.name.text);
    } else if (isVariableStatement(statement)) {
      for (const item of statement.declarationList.declarations) {
        if (!isIdentifier(item.name)) return;
        collect(item, item.name.text);
      }
    } else if (isModuleDeclaration(statement)) {
      if (isIdentifier(statement.name) && statement.name.text !== 'global')
        collect(statement, statement.name.text);
      else collect(statement);
    } else if (isExportAssignment(statement)) {
      if (statement.isExportEquals) return;
      collect(statement, 'default');
    } else if (
      isClassDeclaration(statement) ||
      isInterfaceDeclaration(statement) ||
      isTypeAliasDeclaration(statement) ||
      isFunctionDeclaration(statement) ||
      isEnumDeclaration(statement)
    ) {
      const name = statement.name?.text ?? 'default';
      collect(statement, name);
      if (
        statement.modifiers?.some(
          (mod) => mod.kind === SyntaxKind.DefaultKeyword
        )
      )
        link(name, 'default');
    } else return;
  }
  return {dependents, global};
}

export function projectNames(
  surface: Surface | undefined,
  inputs: Names,
  available: Names
) {
  if (!surface) return {names: available, publishes: true};
  if (inputs === 'all')
    return {names: available, publishes: surface.global.size > 0};
  const reached = new Set(inputs);
  const names = new Set<string>();
  for (const name of reached) {
    if (available !== 'all' && available.has(name)) names.add(name);
    for (const to of surface.dependents.get(name) ?? []) reached.add(to);
  }
  return {
    names: available === 'all' ? available : names,
    publishes: !surface.global.isDisjointFrom(reached),
  };
}
