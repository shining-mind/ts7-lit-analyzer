import {
  isCallExpression,
  isIdentifier,
  isTypeReferenceNode,
  isImportTypeNode,
  isIntersectionTypeNode,
  isExportDeclaration,
  isNamedExports,
  isStringLiteralLikeNode,
  isFunctionTypeNode,
  isVariableDeclaration,
  isLiteralTypeNode,
  isTypeQueryNode,
  SyntaxKind,
  type SourceFile,
  type IntersectionTypeNode,
  type TypeNode,
} from 'typescript/ast';
import {
  SymbolFlags,
  TypeFlags,
  type Checker,
  type Symbol,
} from 'typescript/async';
import {
  referencedSymbol,
  type ClassLikeDeclaration,
} from '../strategies/abstract.js';
import type {ModuleSyntax} from './syntax.js';

type DeclarationLink = (
  file: string,
  specifier: string,
  name: string
) => SourceFile | undefined;

/** Check the selected name only, within the recovery traversal budget.
 * A checker can expose the first of two conflicting star exports even on an
 * invalid barrel. Require every value route to converge. The cache and all
 * native symbols die with this scan. Null means no export on that branch. */
export function mixinExports(checker: Checker, resolve: DeclarationLink) {
  const values = new Map<string, Symbol | null | undefined>();
  async function visit(
    file: SourceFile,
    name: string,
    depth: number
  ): Promise<Symbol | null | undefined> {
    if (depth > 24) return;
    const key = JSON.stringify([file.fileName, name]);
    if (values.has(key)) return values.get(key);
    values.set(key, undefined); // A cycle cannot establish a unique origin.
    const stars: string[] = [];
    let direct: {name: string; from?: string} | undefined;
    for (const statement of file.statements) {
      if (!isExportDeclaration(statement)) continue;
      const from =
        statement.moduleSpecifier &&
        isStringLiteralLikeNode(statement.moduleSpecifier)
          ? statement.moduleSpecifier.text
          : undefined;
      if (!statement.exportClause) {
        if (from && !statement.isTypeOnly) stars.push(from);
        continue;
      }
      if (!isNamedExports(statement.exportClause)) continue;
      for (const item of statement.exportClause.elements) {
        if (item.name.text !== name) continue;
        if (direct || statement.isTypeOnly || item.isTypeOnly) return;
        direct = {
          name: (item.propertyName ?? item.name).text,
          ...(from && {from}),
        };
      }
    }
    const module = await checker.getSymbolAtLocation(file);
    if (!module) return;
    const exported = (await checker.getExportsOfModule(module)).find(
      (s) => s.name === name
    );
    if (!exported) {
      if (direct) return;
      values.set(key, null);
      return null;
    }
    const value =
      exported.flags & SymbolFlags.Alias
        ? await checker.getAliasedSymbol(exported)
        : exported;
    if (
      !value ||
      !(value.flags & SymbolFlags.Value) ||
      value.declarations.length !== 1
    )
      return;
    const declaration = await value.valueDeclaration?.resolve();
    if (!declaration || !isVariableDeclaration(declaration)) return;
    if (direct?.from) {
      const linked = resolve(file.fileName, direct.from, direct.name);
      if (
        !linked ||
        (await visit(linked, direct.name, depth + 1))?.id !== value.id
      )
        return;
    } else if (declaration.getSourceFile() !== file) {
      if (direct || !stars.length) return;
      let found = false;
      for (const from of stars) {
        const linked = resolve(file.fileName, from, name);
        if (!linked) return;
        const candidate = await visit(linked, name, depth + 1);
        if (candidate === null) continue;
        if (candidate?.id !== value.id) return;
        found = true;
      }
      if (!found) return;
    }
    values.set(key, value);
    return value;
  }
  return async (file: string, specifier: string, name: string) => {
    const target = resolve(file, specifier, name);
    if (!target) return;
    const value = await visit(target, name, 0);
    const variable = await value?.valueDeclaration?.resolve();
    return variable &&
      isVariableDeclaration(variable) &&
      variable.type &&
      isFunctionTypeNode(variable.type)
      ? variable.type
      : undefined;
  };
}

function argument(type: TypeNode) {
  return isTypeReferenceNode(type) && type.typeArguments?.length === 1
    ? type.typeArguments[0]
    : undefined;
}

/** All type queries stay on the declaration side of the consumer program.
 * The JS call supplies identifiers only. No synthetic checker nodes. */
export async function mixinInput(
  checker: Checker,
  intersection: IntersectionTypeNode,
  cls: ClassLikeDeclaration,
  js: ModuleSyntax,
  signatureFor: ReturnType<typeof mixinExports>
) {
  const heritage = cls.heritageClauses?.find(
    (c) => c.token === SyntaxKind.ExtendsKeyword
  )?.types[0];
  const call =
    heritage && 'expression' in heritage ? heritage.expression : undefined;
  if (
    !call ||
    !isCallExpression(call) ||
    !isIdentifier(call.expression) ||
    call.questionDotToken ||
    call.arguments.length !== 1 ||
    !isIdentifier(call.arguments[0]) ||
    intersection.types.length !== 2
  )
    return;
  const parent = call.arguments[0].text;
  const helper = call.expression.text;
  const entry = js.imports.get(helper);
  if (!entry?.from || js.unsafe.has(helper) || js.unsafe.has(parent)) return;
  const added = intersection.types.map(argument).find(Boolean);
  if (
    !added ||
    !isImportTypeNode(added) ||
    added.isTypeOf ||
    added.attributes ||
    !added.qualifier ||
    !isIdentifier(added.qualifier) ||
    !isLiteralTypeNode(added.argument) ||
    !isStringLiteralLikeNode(added.argument.literal) ||
    added.argument.literal.text !== entry.from
  )
    return;
  const signature = await signatureFor(
    intersection.getSourceFile().fileName,
    entry.from,
    entry.name
  );
  if (
    !signature ||
    signature.parameters.length !== 1 ||
    signature.typeParameters?.length !== 1 ||
    !signature.type ||
    !isIntersectionTypeNode(signature.type) ||
    signature.type.types.length !== 2
  )
    return;
  const parameter = signature.parameters[0];
  const typeName = signature.typeParameters[0].name.text;
  const usesParameter = (t: TypeNode) =>
    isTypeReferenceNode(t) &&
    isIdentifier(t.typeName) &&
    t.typeName.text === typeName &&
    !t.typeArguments;
  if (
    parameter.dotDotDotToken ||
    parameter.questionToken ||
    !parameter.type ||
    !usesParameter(parameter.type) ||
    !signature.type.types.some(usesParameter)
  )
    return;
  const feature = signature.type.types.map(argument).find(Boolean);
  if (
    !feature ||
    !isTypeReferenceNode(feature) ||
    feature.typeArguments ||
    !isIdentifier(feature.typeName)
  )
    return;
  const expected = await referencedSymbol(checker, added.qualifier);
  const actual = await referencedSymbol(checker, feature.typeName);
  if (!expected?.declarations.length || actual?.id !== expected.id) return;

  // Verify the actual results of the two constructor wrappers. A type
  // alias can ignore its argument or name an object instead of a class.
  for (const wrapper of [added.parent, feature.parent]) {
    if (!isTypeReferenceNode(wrapper)) return;
    const type = await checker.getTypeFromTypeNode(wrapper);
    const signatures = await type.getConstructSignatures();
    if (signatures.length !== 1) return;
    const result = await checker.getReturnTypeOfSignature(signatures[0]);
    if ((await result.getSymbol())?.id !== expected.id) return;
  }
  const base = intersection.types.find(isTypeQueryNode);
  const constraint = signature.typeParameters[0].constraint;
  if (!base || !constraint) return;
  const source = await checker.getTypeFromTypeNode(base);
  const targetType = await checker.getTypeFromTypeNode(constraint);
  if (
    (source.flags | targetType.flags) &
      (TypeFlags.Any | TypeFlags.Never | TypeFlags.Unknown) ||
    !(await source.getConstructSignatures()).length ||
    !(await targetType.getConstructSignatures()).length ||
    !(await checker.isTypeAssignableTo(source, targetType))
  )
    return;
  return parent;
}
