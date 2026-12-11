import {TypeFlags, type Checker, type Type} from 'typescript/async';

import type {
  BooleanBindingCompatibility,
  EventListenerCompatibility,
} from '../contracts.js';
import {selectDeclaration} from './collection.js';

export async function booleanBindingCompatibility(
  source: Type,
  target: Type
): Promise<BooleanBindingCompatibility> {
  const sourceResult = await legacyBooleanSource(source);
  if (sourceResult !== 'compatible') return sourceResult;
  return (await acceptsBoolean(target)) ? 'compatible' : 'incompatible-target';
}

async function legacyBooleanSource(
  type: Type
): Promise<'compatible' | 'incompatible-source' | 'incomplete'> {
  if (type.flags & (TypeFlags.Any | TypeFlags.Never)) return 'compatible';
  if (type.flags & TypeFlags.Unknown || type.isErrorType()) return 'incomplete';
  if (type.isUnionType()) {
    for (const constituent of await type.getTypes()) {
      const result = await legacyBooleanSource(constituent);
      if (result !== 'compatible') return result;
    }
    return 'compatible';
  }
  if (type.isIntersectionType()) {
    let incomplete = false;
    for (const constituent of await type.getTypes()) {
      const result = await legacyBooleanSource(constituent);
      if (result === 'compatible') return 'compatible';
      if (result === 'incomplete') incomplete = true;
    }
    return incomplete ? 'incomplete' : 'incompatible-source';
  }
  if (type.isTypeParameter()) {
    const constraint = await type.getConstraint();
    return constraint ? legacyBooleanSource(constraint) : 'incomplete';
  }
  return type.flags &
    (TypeFlags.Boolean |
      TypeFlags.BooleanLiteral |
      TypeFlags.Null |
      TypeFlags.Undefined)
    ? 'compatible'
    : 'incompatible-source';
}

async function acceptsBoolean(type: Type): Promise<boolean> {
  if (type.flags & TypeFlags.Any) return true;
  if (type.isErrorType()) return false;
  if (type.isUnionType() || type.isIntersectionType()) {
    // Keep the legacy boolean-compatible target policy, not exact assignability.
    for (const constituent of await type.getTypes()) {
      if (await acceptsBoolean(constituent)) return true;
    }
    return false;
  }
  if (type.isTypeParameter()) {
    const constraint = await type.getConstraint();
    return constraint ? acceptsBoolean(constraint) : false;
  }
  return Boolean(type.flags & (TypeFlags.Boolean | TypeFlags.BooleanLiteral));
}

export async function eventListenerCompatibility(
  checker: Checker,
  type: Type
): Promise<EventListenerCompatibility> {
  if (type.flags & (TypeFlags.Any | TypeFlags.Never)) return 'compatible';
  if (type.flags & TypeFlags.Unknown || type.isErrorType()) return 'incomplete';
  if (type.flags & (TypeFlags.Null | TypeFlags.Undefined)) return 'compatible';
  if (type.isUnionType()) {
    for (const constituent of await type.getTypes()) {
      const result = await eventListenerCompatibility(checker, constituent);
      if (result !== 'compatible') return result;
    }
    return 'compatible';
  }
  if ((await type.getCallSignatures()).length > 0) return 'compatible';

  const handleEvent = await type.getProperty('handleEvent');
  const declaration = handleEvent
    ? await selectDeclaration(handleEvent)
    : undefined;
  if (!handleEvent || !declaration) return 'incompatible';
  const handleEventType = await checker.getTypeOfSymbolAtLocation(
    handleEvent,
    declaration
  );
  if (handleEventType.flags & TypeFlags.Any) return 'compatible';
  if (
    handleEventType.flags & TypeFlags.Unknown ||
    handleEventType.isErrorType()
  ) {
    return 'incomplete';
  }
  return (await handleEventType.getCallSignatures()).length > 0
    ? 'compatible'
    : 'incompatible';
}
