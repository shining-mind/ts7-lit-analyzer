import {
  isImportDeclaration,
  isStringLiteralLikeNode,
  isNamedImports,
  isNamedExports,
  isExportDeclaration,
  isClassDeclaration,
  isIdentifier,
  isVariableStatement,
  isIntersectionTypeNode,
  isTypeQueryNode,
  isExpressionStatement,
  isCallExpression,
  isBinaryExpression,
  isFunctionDeclaration,
  SyntaxKind,
  type SourceFile,
  type IntersectionTypeNode,
} from 'typescript/ast';
import type {
  ClassLikeDeclaration,
  FrameworkStrategy,
} from '../strategies/abstract.js';
import {bundledSetup} from './bundled-class.js';
import {staticSetup, type StaticSetup} from './static-setup.js';

export interface Reference {
  name: string;
  from?: string;
  position?: number;
  typeOnly?: boolean;
}
export interface NamedImport extends Reference {
  from: string;
  position: number;
}

export interface ModuleSyntax {
  imports: Map<string, NamedImport>;
  exports: Map<string, Reference>;
  classes: Map<string, ClassLikeDeclaration>;
  setup: Map<string, StaticSetup>;
  bases: Map<string, string>;
  intersections: Map<string, IntersectionTypeNode>;
  bindings: Set<string>;
  unsafe: Set<string>;
  sideEffects: string[];
  stars: string[];
}

export function syntax(
  file: SourceFile,
  strategies: readonly FrameworkStrategy[]
) {
  const info: ModuleSyntax = {
    imports: new Map(),
    exports: new Map(),
    classes: new Map(),
    setup: new Map(),
    bases: new Map(),
    intersections: new Map(),
    bindings: new Set(),
    unsafe: new Set(),
    sideEffects: [],
    stars: [],
  };
  function bind(name: string) {
    if (info.bindings.has(name)) info.unsafe.add(name);
    info.bindings.add(name);
  }

  function addExport(name: string, reference: Reference) {
    if (info.exports.has(name)) {
      info.unsafe.add(name);
    }
    info.exports.set(name, reference);
  }

  function addClass(name: string, node: ClassLikeDeclaration) {
    info.classes.set(name, node);
    const base = node.heritageClauses?.find(
      (c) => c.token === SyntaxKind.ExtendsKeyword
    )?.types[0];
    if (base && 'expression' in base && isIdentifier(base.expression))
      info.bases.set(name, base.expression.text);
  }
  for (const statement of file.statements) {
    if (
      isImportDeclaration(statement) &&
      isStringLiteralLikeNode(statement.moduleSpecifier)
    ) {
      const from = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      if (!clause) info.sideEffects.push(from);
      if (clause?.name) bind(clause.name.text);
      const names = clause?.namedBindings;
      if (names && isNamedImports(names)) {
        for (const item of names.elements) {
          const key = item.name.text;
          const name = (item.propertyName ?? item.name).text;
          bind(key);
          info.imports.set(key, {
            from,
            name,
            position: statement.moduleSpecifier.pos,
            typeOnly:
              clause.phaseModifier === SyntaxKind.TypeKeyword ||
              item.isTypeOnly,
          });
        }
      } else if (names) bind(names.name.text);
    } else if (isExportDeclaration(statement)) {
      const from =
        statement.moduleSpecifier &&
        isStringLiteralLikeNode(statement.moduleSpecifier)
          ? statement.moduleSpecifier.text
          : undefined;
      if (!statement.exportClause && from) info.stars.push(from);
      if (statement.exportClause && isNamedExports(statement.exportClause)) {
        for (const item of statement.exportClause.elements) {
          addExport(item.name.text, {
            name: (item.propertyName ?? item.name).text,
            ...(from ? {from, position: statement.moduleSpecifier!.pos} : {}),
            typeOnly: statement.isTypeOnly || item.isTypeOnly,
          });
        }
      }
    } else if (isClassDeclaration(statement) && statement.name) {
      const name = statement.name.text;
      bind(name);
      addClass(name, statement);
      if (
        statement.modifiers?.some((m) => m.kind === SyntaxKind.ExportKeyword)
      ) {
        addExport(
          statement.modifiers.some((m) => m.kind === SyntaxKind.DefaultKeyword)
            ? 'default'
            : name,
          {name}
        );
      }
    } else if (isVariableStatement(statement)) {
      for (const variable of statement.declarationList.declarations) {
        if (!isIdentifier(variable.name)) continue;
        const name = variable.name.text;
        bind(name);
        const bundled = bundledSetup(variable);
        if (bundled) {
          const setup = staticSetup(bundled, strategies);
          if (!setup) {
            info.unsafe.add(name);
            continue;
          }
          info.setup.set(name, setup);
          addClass(name, bundled.node);
          if (
            statement.modifiers?.some(
              (m) => m.kind === SyntaxKind.ExportKeyword
            )
          )
            addExport(name, {name});
        }
        if (variable.type && isIntersectionTypeNode(variable.type)) {
          const bases = variable.type.types.filter(isTypeQueryNode);
          if (bases.length === 1 && isIdentifier(bases[0].exprName)) {
            info.bases.set(name, bases[0].exprName.text);
            info.intersections.set(name, variable.type);
          } else info.unsafe.add(name);
        }
      }
    } else if (isFunctionDeclaration(statement) && statement.name)
      bind(statement.name.text);
    else if (
      isExpressionStatement(statement) &&
      isBinaryExpression(statement.expression) &&
      isIdentifier(statement.expression.left)
    ) {
      const {left, right} = statement.expression;
      if (
        !isCallExpression(right) ||
        !isIdentifier(right.expression) ||
        !right.arguments[1] ||
        !isIdentifier(right.arguments[1]) ||
        right.arguments[1].text !== left.text
      )
        info.unsafe.add(left.text);
    }
  }
  // Local re-exports still refer to the imported identity.
  for (const [key, ref] of info.exports) {
    const imported = info.imports.get(ref.name);
    if (!ref.from && imported) {
      if (info.unsafe.has(ref.name)) {
        info.unsafe.add(key);
      }
      info.exports.set(
        key,
        ref.typeOnly ? {...imported, typeOnly: true} : imported
      );
    }
  }
  return info;
}

export function valueExport(info: ModuleSyntax | undefined, name: string) {
  if (!info || info.unsafe.has(name)) {
    return;
  }
  const ref = info.exports.get(name);
  return ref?.typeOnly ? undefined : ref;
}

export function exportedClass(info: ModuleSyntax | undefined, name: string) {
  const ref = valueExport(info, name);
  if (!ref || ref.from || info?.unsafe.has(ref.name)) {
    return;
  }
  return info?.classes.has(ref.name) ? ref.name : undefined;
}
