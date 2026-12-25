import {SymbolFlags, type Checker, type Type} from 'typescript/async';
import {
  isPropertyDeclaration,
  isPropertySignatureDeclaration,
} from 'typescript/ast';
import {isResolvedWriteType} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {Targets} from './targets.js';

/** Resolve one global mapping without changing the declaration used by reads. */
export async function genericReceiver(
  targets: Targets,
  tag: string
): Promise<Type | undefined> {
  const map = await targets.elementMap();
  const entry = await map?.getProperty(tag);
  if (!entry?.declarations.length || entry.flags & SymbolFlags.Optional) {
    return;
  }

  const {checker} = targets.context.checks;
  const type = await checker.getTypeOfSymbol(entry);
  if (!type.isTypeReference() || type.isClassOrInterface()) {
    return;
  }

  const target = await type.getTarget();
  if (
    targets.component(tag) &&
    target.id !== (await targets.instance(tag))?.id
  ) {
    return;
  }

  // A merged symbol can expose only the first of two conflicting annotations.
  if (entry.declarations.length > 1) {
    const args = await checker.getTypeArguments(type);
    for (const handle of entry.declarations) {
      const node = await handle.resolve();
      if (!node || !isPropertySignatureDeclaration(node) || !node.type) {
        return;
      }

      const other = await checker.getTypeFromTypeNode(node.type);
      if (
        other.id !== type.id &&
        !(await sameInstantiation(checker, other, target, args))
      ) {
        return;
      }
    }
  }

  return type;
}

async function sameInstantiation(
  checker: Checker,
  other: Type,
  target: Type,
  args: readonly Type[]
) {
  if (!other.isTypeReference() || (await other.getTarget()).id !== target.id) {
    return false;
  }

  const actual = await checker.getTypeArguments(other);
  return (
    actual.length === args.length &&
    actual.every((arg, i) => arg.id === args[i].id)
  );
}

export async function genericField(
  checker: Checker,
  receiver: Type | undefined,
  name: string,
  write?: Type
) {
  if (!receiver) {
    return write && (await isResolvedWriteType(checker, write))
      ? write
      : undefined;
  }

  const member = await receiver.getProperty(name);
  if (!member) {
    return;
  }

  // A property-declared auto-accessor is a field. For explicit accessors
  // only the setter parameter supplied by discovery is a write target.
  if (
    member.flags & SymbolFlags.Accessor &&
    (!member.declarations.length ||
      !member.declarations.every(isPropertyDeclaration.Handle))
  ) {
    return write;
  }

  const field = await checker.getNonMissingTypeOfSymbol(member);
  return (await isResolvedWriteType(checker, field)) ? field : undefined;
}
