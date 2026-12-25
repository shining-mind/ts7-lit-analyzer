import {TypeFlags, type Checker, type Type} from 'typescript/async';
import {selectDeclaration} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {Targets} from './semantics/targets.js';
import type {
  BooleanBindingCompatibility,
  EventListenerCompatibility,
} from './compatibility.js';

export async function mayBeLitStaticValue(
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

export async function booleanBindingCompatibility(
  source: Type,
  target: Type
): Promise<BooleanBindingCompatibility> {
  const sourceResult = await classifyBooleanSource(source);
  if (sourceResult !== 'compatible') {
    return sourceResult;
  }

  return (await acceptsBoolean(target)) ? 'compatible' : 'incompatible-target';
}

export async function classifyBooleanSource(
  type: Type
): Promise<'compatible' | 'incompatible-source' | 'incomplete'> {
  if (type.flags & TypeFlags.Unknown || type.isErrorType()) {
    return 'incomplete';
  }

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

export async function acceptsBoolean(type: Type): Promise<boolean> {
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

async function isCallable(targets: Targets, type: Type) {
  if ((await type.getCallSignatures()).length > 0) {
    return true;
  }

  // TS7 exposes no call signature on the global Function interface.
  return (
    type.isClassOrInterface() &&
    type.id === (await targets.global('Function'))?.id
  );
}

export async function eventListenerCompatibility(
  targets: Targets,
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
      const result = await eventListenerCompatibility(targets, constituent);
      if (result !== 'compatible') {
        return result;
      }
    }

    return 'compatible';
  }

  if (await isCallable(targets, type)) {
    return 'compatible';
  }

  const handleEvent = await type.getProperty('handleEvent');
  const declaration = handleEvent
    ? await selectDeclaration(handleEvent)
    : undefined;

  if (!handleEvent || !declaration) {
    return 'incompatible';
  }

  const {checker} = targets.context.checks;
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

  return (await isCallable(targets, handleEventType))
    ? 'compatible'
    : 'incompatible';
}
