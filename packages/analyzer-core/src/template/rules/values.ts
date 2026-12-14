import {TypeFlags, type Type} from 'typescript/async';
import {
  isCallExpression,
  isSpreadElement,
  isParenthesizedExpression,
  type Node,
} from 'typescript/ast';
import {selectDeclaration} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {LitBindingRecord} from '../lit-document.js';
import type {BindingContext} from '../binding-context.js';
import {identity} from './nodes.js';

export type Outcome =
  | Type
  | 'nothing'
  | 'noChange'
  | 'incomplete'
  | 'opaque'
  | 'bad-payload'
  | 'invalid'
  | 'handled';
const childOnly = new Set([
  'repeat',
  'unsafeHTML',
  'unsafeSVG',
  'unsafeMathML',
  'templateContent',
  'asyncAppend',
]);

function placed(name: string, arity: number, binding: LitBindingRecord) {
  const {kind, shape, expressionRanges} = binding;
  if (name === 'ref') return kind === 'element' && arity === 1;
  if (name === 'live')
    return (
      ['property', 'attribute', 'boolean-attribute'].includes(kind) &&
      shape === 'expression-only' &&
      arity === 1
    );

  if (name === 'classMap' || name === 'styleMap')
    return (
      kind === 'attribute' &&
      binding.name?.toLowerCase() === name.slice(0, -3) &&
      expressionRanges.length === 1 &&
      arity === 1
    );

  if (!childOnly.has(name)) return undefined;
  return (
    kind === 'child' &&
    (name === 'repeat'
      ? arity === 2 || arity === 3
      : name === 'asyncAppend'
        ? arity === 1 || arity === 2
        : arity === 1)
  );
}

export async function outcomes(
  checks: BindingContext,
  binding: LitBindingRecord,
  index: number
) {
  const range = binding.expressionRanges[index];
  const node = await checks.expressionNode(range);
  const source = await checks.expression(range);
  return resolve(checks, binding, source, node, new Set());
}

async function resolve(
  checks: BindingContext,
  binding: LitBindingRecord,
  type: Type | undefined,
  node: Node | undefined,
  seen: Set<number>,
  splitNullish = false
): Promise<Outcome[]> {
  while (node && isParenthesizedExpression(node)) node = node.expression;
  if (node && isCallExpression(node)) {
    const origin = await identity(checks.checker, node.expression);
    if (
      origin?.file.includes('/node_modules/lit-html/') &&
      /\/directives\/[^/]+\.d\.ts$/.test(origin.file)
    ) {
      const name = origin.symbol.name;
      const args = node.arguments;
      const valid = placed(name, args.length, binding);
      if (args.some(isSpreadElement)) return ['opaque'];
      if (valid === false) return ['invalid'];
      if (name === 'live' || name === 'ifDefined') {
        const arg = args[0];
        if (!arg) return name === 'ifDefined' ? ['nothing'] : ['invalid'];
        const values = await resolve(
          checks,
          binding,
          await checks.checker.getTypeAtLocation(arg),
          arg,
          seen,
          splitNullish || name === 'ifDefined'
        );

        return name === 'ifDefined'
          ? values.map((value) =>
              typeof value !== 'string' &&
              value.flags & (TypeFlags.Null | TypeFlags.Undefined)
                ? 'nothing'
                : value
            )
          : values;
      }

      if (valid && ['unsafeHTML', 'unsafeSVG', 'unsafeMathML'].includes(name)) {
        const arg = args[0];
        const value = await checks.checker.getTypeAtLocation(arg);
        const branches = await resolve(checks, binding, value, undefined, seen);
        const result: Outcome[] = [];

        for (const branch of branches) {
          if (typeof branch === 'string') {
            result.push(
              branch === 'nothing' || branch === 'noChange'
                ? 'handled'
                : 'opaque'
            );
          } else if (
            branch.flags & (TypeFlags.Null | TypeFlags.Undefined) ||
            (await checks.checker.isTypeAssignableTo(
              branch,
              await checks.checker.getStringType()
            ))
          )
            result.push('handled');
          else result.push('bad-payload');
        }

        return result;
      }

      if (valid && (name === 'classMap' || name === 'styleMap'))
        return [await checks.checker.getStringType()];

      if (valid) return ['handled'];
    }
  }

  if (
    !type ||
    type.isErrorType() ||
    type.flags & TypeFlags.Unknown ||
    seen.has(type.id)
  )
    return ['incomplete'];
  const path = new Set(seen).add(type.id);
  if (
    type.isUnionType() ||
    type.isIntersectionType() ||
    type.isTypeParameter()
  ) {
    const parts = type.isTypeParameter()
      ? [await type.getConstraint()]
      : await type.getTypes();
    const values: Outcome[] = [];
    let unchanged = true;

    for (const part of parts) {
      const branch = await resolve(
        checks,
        binding,
        part,
        undefined,
        path,
        splitNullish
      );

      if (branch.length !== 1 || branch[0] !== part) unchanged = false;
      values.push(...branch);
    }
    // Preserve generic correlations only when no branch changed its runtime value.
    if (type.isIntersectionType()) return unchanged ? [type] : ['incomplete'];
    if (binding.kind === 'property' && !splitNullish && unchanged)
      return [type];
    return values;
  }

  if (!(type.flags & (TypeFlags.Object | TypeFlags.UniqueESSymbol)))
    return [type];
  const symbol = await type.getSymbol();
  if (
    !symbol ||
    !['nothing', 'noChange', 'DirectiveResult'].includes(symbol.name)
  )
    return [type];
  const declaration = await selectDeclaration(symbol);
  const file = declaration?.getSourceFile().fileName.replaceAll('\\', '/');
  if (!file?.includes('/node_modules/lit-html/')) return [type];
  if (
    (symbol.name === 'nothing' || symbol.name === 'noChange') &&
    /\/(?:lit-html|index)\.d\.ts$/.test(file)
  )
    return [symbol.name];
  if (symbol.name !== 'DirectiveResult' || !file.endsWith('/directive.d.ts'))
    return [type];
  const output = await effectiveOutput(checks, type);
  return output
    ? resolve(checks, binding, output, undefined, path, splitNullish)
    : ['opaque'];
}

async function effectiveOutput(checks: BindingContext, type: Type) {
  if (!type.isTypeReference()) return;
  const [constructor] = await checks.checker.getTypeArguments(type);
  const signatures = await constructor?.getConstructSignatures();
  if (signatures?.length !== 1) return;
  const instance = await signatures[0].getReturnType();
  const symbol = await instance.getSymbol();
  const declaration = symbol && (await selectDeclaration(symbol));
  if (
    !declaration ||
    declaration.getSourceFile().fileName.includes('/node_modules/lit-html/')
  )
    return;
  if (await instance.getProperty('setValue')) return;
  const update = await instance.getProperty('update');
  const method = update && (await selectDeclaration(update));
  if (!method) return;
  const file = method.getSourceFile().fileName.replaceAll('\\', '/');
  const delegates =
    /\/node_modules\/lit-html\/(?:development\/)?directive\.d\.ts$/.test(file);
  if (!delegates && file.includes('/node_modules/lit-html/')) return;
  const fn = await checks.checker.getTypeOfPropertyOfType(
    instance,
    delegates ? 'render' : 'update'
  );

  const calls = await fn?.getCallSignatures();
  if (calls?.length !== 1) return;
  const result = await calls[0].getReturnType();
  if (await result.getProperty('then')) return;
  return result.flags & (TypeFlags.Any | TypeFlags.Unknown | TypeFlags.Never)
    ? undefined
    : result;
}
