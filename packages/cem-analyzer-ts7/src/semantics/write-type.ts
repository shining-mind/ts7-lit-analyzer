import type {Checker, Type, TypeParameter} from 'typescript/async';
import {isInferTypeNode} from 'typescript/ast';

/**
 * Only inspect what the checker still exposes on the write type. In particular,
 * a reduced union is usable even if TypeScript diagnosed its original syntax.
 */
export async function isResolvedWriteType(
  checker: Checker,
  type: Type,
  role: 'field' | 'setter' = 'setter'
) {
  const pending = [type];
  const seen = new Set<number>();

  // TS7 specializes fields on the receiver. Setter types come from the
  // declaration, where a component parameter can still be open.
  const boundSymbols = role === 'setter' ? new Set<number>() : undefined;

  // Conditional types can clone a parameter. Its declaring signature or
  // mapped type still binds the same symbol in this checker snapshot.
  async function bind(parameter: TypeParameter) {
    if (!boundSymbols) {
      return;
    }

    const symbol = await parameter.getSymbol();
    if (symbol) {
      boundSymbols.add(symbol.id);
    }
  }

  while (pending.length) {
    const current = pending.pop()!;
    if (seen.has(current.id)) {
      continue;
    }
    seen.add(current.id);

    if (current.isErrorType()) {
      return false;
    }

    if (current.isTypeParameter()) {
      if (boundSymbols) {
        const symbol = await current.getSymbol();
        if (!symbol) {
          return false;
        }

        if (boundSymbols.has(symbol.id)) {
          continue;
        }

        const declaration = await symbol.declarations[0]?.resolve();
        if (!declaration || !isInferTypeNode(declaration.parent)) {
          return false;
        }
      }

      const constraint = await current.getConstraint();
      if (constraint) {
        pending.push(constraint);
      }

      continue;
    }

    // Inspect the arguments of a named application directly. Expanding
    // recursive containers into their members can produce unbounded types.
    if (
      current.isObjectType() ||
      current.isUnionType() ||
      current.isIntersectionType()
    ) {
      const args = await current.getAliasTypeArguments();
      if (args.length) {
        pending.push(...args);
        continue;
      }
    }

    if (current.isTypeReference()) {
      pending.push(...(await checker.getTypeArguments(current)));
    } else if (
      current.isUnionType() ||
      current.isIntersectionType() ||
      current.isTemplateLiteralType()
    ) {
      pending.push(...(await current.getTypes()));
    } else if (current.isIndexType() || current.isStringMappingType()) {
      pending.push(await current.getTarget());
    } else if (current.isIndexedAccessType()) {
      pending.push(await current.getObjectType(), await current.getIndexType());
    } else if (current.isConditionalType()) {
      pending.push(
        await current.getCheckType(),
        await current.getExtendsType(),
        await current.getTrueType(),
        await current.getFalseType()
      );
    } else if (current.isMappedType()) {
      await bind(await current.getTypeParameter());
      pending.push(
        await current.getConstraintType(),
        await current.getTemplateType()
      );
    } else if (current.isObjectType() && !current.isClassOrInterface()) {
      const members = [...(await current.getProperties())];
      const signatures = [
        ...(await current.getCallSignatures()),
        ...(await current.getConstructSignatures()),
      ];
      for (const signature of signatures) {
        for (const parameter of await signature.getTypeParameters()) {
          await bind(parameter);
          const constraint = await parameter.getConstraint();
          const fallback = await parameter.getDefault();
          if (constraint) {
            pending.push(constraint);
          }
          if (fallback) {
            pending.push(fallback);
          }
        }
        const self = await signature.getThisParameter();
        if (self) {
          members.push(self);
        }
        const predicate = await checker.getTypePredicateOfSignature(signature);
        if (predicate?.type) {
          pending.push(predicate.type);
        }
        members.push(...(await signature.getParameters()));
        pending.push(await signature.getReturnType());
      }

      if (members.length) {
        pending.push(...(await checker.getTypeOfSymbol(members)));
      }
      for (const index of await current.getIndexInfos()) {
        pending.push(index.valueType);
      }
    }
  }

  return true;
}
