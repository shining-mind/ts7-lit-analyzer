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
  | {payload: Type}
  | 'blocked'
  | 'handled';
export type CheckDirective = (name: string, arity: number) => boolean;

export async function outcomes(
  checks: BindingContext,
  binding: LitBindingRecord,
  index: number,
  checkDirective: CheckDirective
) {
  const range = binding.expressionRanges[index];
  const node = await checks.expressionNode(range);
  const source = await checks.expression(range);
  return resolve(checks, binding, checkDirective, source, node, new Set());
}

async function resolve(
  checks: BindingContext,
  binding: LitBindingRecord,
  checkDirective: CheckDirective,
  type: Type | undefined,
  node: Node | undefined,
  seen: Set<number>,
  splitNullish = false
): Promise<Outcome[]> {
  while (node && isParenthesizedExpression(node)) {
    node = node.expression;
  }

  if (node && isCallExpression(node)) {
    const origin = await identity(checks.checker, node.expression);
    if (
      origin?.file.includes('/node_modules/lit-html/') &&
      /\/directives\/[^/]+\.d\.ts$/.test(origin.file)
    ) {
      const name = origin.symbol.name;
      const args = node.arguments;
      if (args.some(isSpreadElement)) {
        return ['opaque'];
      }

      if (checkDirective(name, args.length)) {
        return ['blocked'];
      }

      if (name === 'live' || name === 'ifDefined') {
        const arg = args[0];
        if (!arg) {
          return name === 'ifDefined' ? ['nothing'] : ['opaque'];
        }

        const values = await resolve(
          checks,
          binding,
          checkDirective,
          await checks.checker.getTypeAtLocation(arg),
          arg,
          seen,
          splitNullish || name === 'ifDefined'
        );

        return name === 'ifDefined'
          ? values.map((value) =>
              typeof value !== 'string' &&
              !('payload' in value) &&
              value.flags & (TypeFlags.Null | TypeFlags.Undefined)
                ? 'nothing'
                : value
            )
          : values;
      }

      if (['unsafeHTML', 'unsafeSVG', 'unsafeMathML'].includes(name)) {
        const arg = args[0];
        if (!arg) {
          return ['opaque'];
        }

        const value = await checks.checker.getTypeAtLocation(arg);
        const branches = await resolve(
          checks,
          binding,
          checkDirective,
          value,
          undefined,
          seen
        );
        const result: Outcome[] = [];

        for (const branch of branches) {
          if (typeof branch === 'string') {
            result.push(
              branch === 'nothing' || branch === 'noChange'
                ? 'handled'
                : 'opaque'
            );
          } else if ('payload' in branch) {
            result.push(branch);
          } else {
            result.push({payload: branch});
          }
        }

        return result;
      }

      if (name === 'classMap' || name === 'styleMap') {
        return [await checks.checker.getStringType()];
      }

      if (
        name === 'ref' ||
        name === 'repeat' ||
        name === 'templateContent' ||
        name === 'asyncAppend'
      ) {
        return ['handled'];
      }
    }
  }

  if (
    !type ||
    type.isErrorType() ||
    type.flags & TypeFlags.Unknown ||
    seen.has(type.id)
  ) {
    return ['incomplete'];
  }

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
        checkDirective,
        part,
        undefined,
        path,
        splitNullish
      );

      if (branch.length !== 1 || branch[0] !== part) {
        unchanged = false;
      }

      values.push(...branch);
    }
    // Preserve generic correlations only when no branch changed its runtime value.
    if (type.isIntersectionType()) {
      return unchanged ? [type] : ['incomplete'];
    }

    if (binding.kind === 'property' && !splitNullish && unchanged) {
      return [type];
    }

    return values;
  }

  if (!(type.flags & (TypeFlags.Object | TypeFlags.UniqueESSymbol))) {
    return [type];
  }

  const symbol = await type.getSymbol();
  if (
    !symbol ||
    !['nothing', 'noChange', 'DirectiveResult'].includes(symbol.name)
  ) {
    return [type];
  }

  const declaration = await selectDeclaration(symbol);
  const file = declaration?.getSourceFile().fileName.replaceAll('\\', '/');
  if (!file?.includes('/node_modules/lit-html/')) {
    return [type];
  }

  if (
    (symbol.name === 'nothing' || symbol.name === 'noChange') &&
    /\/(?:lit-html|index)\.d\.ts$/.test(file)
  ) {
    return [symbol.name];
  }

  if (symbol.name !== 'DirectiveResult' || !file.endsWith('/directive.d.ts')) {
    return [type];
  }

  const output = await effectiveOutput(checks, type);
  return output
    ? resolve(
        checks,
        binding,
        checkDirective,
        output,
        undefined,
        path,
        splitNullish
      )
    : ['opaque'];
}

async function effectiveOutput(checks: BindingContext, type: Type) {
  if (!type.isTypeReference()) {
    return;
  }

  const [constructor] = await checks.checker.getTypeArguments(type);
  const signatures = await constructor?.getConstructSignatures();
  if (signatures?.length !== 1) {
    return;
  }

  const instance = await signatures[0].getReturnType();
  const symbol = await instance.getSymbol();
  const declaration = symbol && (await selectDeclaration(symbol));
  if (
    !declaration ||
    declaration.getSourceFile().fileName.includes('/node_modules/lit-html/')
  ) {
    return;
  }

  if (await instance.getProperty('setValue')) {
    return;
  }

  const update = await instance.getProperty('update');
  const method = update && (await selectDeclaration(update));
  if (!method) {
    return;
  }

  const file = method.getSourceFile().fileName.replaceAll('\\', '/');
  const delegates =
    /\/node_modules\/lit-html\/(?:development\/)?directive\.d\.ts$/.test(file);
  if (!delegates && file.includes('/node_modules/lit-html/')) {
    return;
  }

  const fn = await checks.checker.getTypeOfPropertyOfType(
    instance,
    delegates ? 'render' : 'update'
  );

  const calls = await fn?.getCallSignatures();
  if (calls?.length !== 1) {
    return;
  }

  const result = await calls[0].getReturnType();
  if (await result.getProperty('then')) {
    return;
  }

  return result.flags & (TypeFlags.Any | TypeFlags.Unknown | TypeFlags.Never)
    ? undefined
    : result;
}
