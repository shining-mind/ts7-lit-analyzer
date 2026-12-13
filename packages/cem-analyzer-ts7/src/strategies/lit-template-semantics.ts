import {TypeFlags, type Checker, type Type} from 'typescript/async';

import type {
  BooleanBindingCompatibility,
  EventListenerCompatibility,
} from '../contracts.js';
import {selectDeclaration} from '../semantics/collection.js';
import type {FrameworkTemplateSemantics} from './abstract.js';

export const litTemplateSemantics: FrameworkTemplateSemantics = {
  classifyBindingValue: classifyLitBindingValue,
  mayBeStaticValue: mayBeLitStaticValue,
  checkBooleanBinding: (_checker, source, target) =>
    booleanBindingCompatibility(source, target),
  checkEventListener: eventListenerCompatibility,
};

async function classifyLitBindingValue(
  checker: Checker,
  type: Type,
  seen = new Set<number>()
): Promise<'ordinary' | 'unsupported' | 'incomplete'> {
  if (type.flags & TypeFlags.Unknown || type.isErrorType()) {
    return 'incomplete';
  }

  if (type.isTypeParameter()) {
    if (seen.has(type.id)) {
      return 'incomplete';
    }

    const constraint = await type.getConstraint();
    return constraint
      ? classifyLitBindingValue(checker, constraint, new Set(seen).add(type.id))
      : 'incomplete';
  }

  if (type.isUnionType() || type.isIntersectionType()) {
    let incomplete = false;
    for (const constituent of await type.getTypes()) {
      const result = await classifyLitBindingValue(checker, constituent, seen);
      if (result === 'unsupported') {
        return result;
      }
      incomplete ||= result === 'incomplete';
    }

    return incomplete ? 'incomplete' : 'ordinary';
  }

  const symbol = await type.getSymbol();
  const declaration = symbol ? await selectDeclaration(symbol) : undefined;
  const fileName = declaration?.getSourceFile().fileName.replaceAll('\\', '/');
  if (!symbol || !fileName?.includes('/node_modules/lit-html/')) {
    return 'ordinary';
  }

  const isDirective =
    symbol.name === 'DirectiveResult' && fileName.endsWith('/directive.d.ts');
  const isSentinel =
    (symbol.name === 'noChange' || symbol.name === 'nothing') &&
    (fileName.endsWith('/lit-html.d.ts') || fileName.endsWith('/index.d.ts'));
  return isDirective || isSentinel ? 'unsupported' : 'ordinary';
}

async function mayBeLitStaticValue(
  checker: Checker,
  type: Type,
  seen = new Set<string>()
): Promise<boolean> {
  if (type.flags & (TypeFlags.Any | TypeFlags.Unknown) || type.isErrorType()) {
    return true;
  }

  if (type.isUnionType() || type.isIntersectionType()) {
    for (const constituent of await type.getTypes()) {
      if (await mayBeLitStaticValue(checker, constituent, seen)) {
        return true;
      }
    }

    return false;
  }

  const symbol = await type.getSymbol();
  const declaration = symbol ? await selectDeclaration(symbol) : undefined;
  const fileName = declaration?.getSourceFile().fileName.replaceAll('\\', '/');

  if (
    symbol?.name === 'StaticValue' &&
    fileName?.includes('/node_modules/lit-html/') === true &&
    fileName.endsWith('/static.d.ts')
  ) {
    return true;
  }

  const declarationKey = declaration
    ? `${fileName}:${declaration.getStart()}:${declaration.end}`
    : undefined;

  if (declarationKey) {
    if (seen.has(declarationKey)) {
      return false;
    }

    seen.add(declarationKey);
  }

  if (type.isTypeParameter()) {
    const constraint = await type.getConstraint();
    return constraint ? mayBeLitStaticValue(checker, constraint, seen) : true;
  }

  for (const baseType of (await type.getBaseTypes()) ?? []) {
    if (await mayBeLitStaticValue(checker, baseType, seen)) {
      return true;
    }
  }

  if (symbol || type.flags & TypeFlags.Conditional) {
    const constraint = await checker.getBaseConstraintOfType(type);
    if (constraint) {
      return mayBeLitStaticValue(checker, constraint, seen);
    }
  }

  return false;
}

async function booleanBindingCompatibility(
  source: Type,
  target: Type
): Promise<BooleanBindingCompatibility> {
  const sourceResult = await classifyBooleanSource(source);
  if (sourceResult !== 'compatible') {
    return sourceResult;
  }

  return (await acceptsBoolean(target)) ? 'compatible' : 'incompatible-target';
}

async function classifyBooleanSource(
  type: Type
): Promise<'compatible' | 'incompatible-source' | 'incomplete'> {
  if (
    type.flags &
    (TypeFlags.Any |
      TypeFlags.Never |
      TypeFlags.Boolean |
      TypeFlags.BooleanLiteral |
      TypeFlags.Null |
      TypeFlags.Undefined)
  ) {
    return 'compatible';
  }
  if (type.flags & TypeFlags.Unknown || type.isErrorType()) {
    return 'incomplete';
  }

  if (type.isUnionType()) {
    for (const constituent of await type.getTypes()) {
      const result = await classifyBooleanSource(constituent);
      if (result !== 'compatible') {
        return result;
      }
    }

    return 'compatible';
  }

  if (type.isIntersectionType()) {
    let incomplete = false;
    for (const constituent of await type.getTypes()) {
      const result = await classifyBooleanSource(constituent);
      if (result === 'compatible') {
        return 'compatible';
      }
      if (result === 'incomplete') {
        incomplete = true;
      }
    }

    return incomplete ? 'incomplete' : 'incompatible-source';
  }

  if (type.isTypeParameter()) {
    const constraint = await type.getConstraint();
    return constraint ? classifyBooleanSource(constraint) : 'incomplete';
  }

  return 'incompatible-source';
}

async function acceptsBoolean(type: Type): Promise<boolean> {
  if (type.isErrorType()) {
    return false;
  }

  if (type.flags & TypeFlags.Any) {
    return true;
  }

  if (type.isUnionType() || type.isIntersectionType()) {
    // Keep the legacy boolean-compatible target policy, not exact assignability.
    for (const constituent of await type.getTypes()) {
      if (await acceptsBoolean(constituent)) {
        return true;
      }
    }

    return false;
  }

  if (type.isTypeParameter()) {
    const constraint = await type.getConstraint();
    return constraint ? acceptsBoolean(constraint) : false;
  }

  return Boolean(type.flags & (TypeFlags.Boolean | TypeFlags.BooleanLiteral));
}

async function eventListenerCompatibility(
  checker: Checker,
  type: Type
): Promise<EventListenerCompatibility> {
  if (type.flags & TypeFlags.Unknown || type.isErrorType()) {
    return 'incomplete';
  }

  if (
    type.flags &
    (TypeFlags.Any | TypeFlags.Never | TypeFlags.Null | TypeFlags.Undefined)
  ) {
    return 'compatible';
  }

  if (type.isUnionType()) {
    for (const constituent of await type.getTypes()) {
      const result = await eventListenerCompatibility(checker, constituent);
      if (result !== 'compatible') {
        return result;
      }
    }

    return 'compatible';
  }

  if ((await type.getCallSignatures()).length > 0) {
    return 'compatible';
  }

  const handleEvent = await type.getProperty('handleEvent');
  const declaration = handleEvent
    ? await selectDeclaration(handleEvent)
    : undefined;

  if (!handleEvent || !declaration) {
    return 'incompatible';
  }

  const handleEventType = await checker.getTypeOfSymbolAtLocation(
    handleEvent,
    declaration
  );

  if (
    handleEventType.flags & TypeFlags.Unknown ||
    handleEventType.isErrorType()
  ) {
    return 'incomplete';
  }

  if (handleEventType.flags & TypeFlags.Any) {
    return 'compatible';
  }

  return (await handleEventType.getCallSignatures()).length > 0
    ? 'compatible'
    : 'incompatible';
}
