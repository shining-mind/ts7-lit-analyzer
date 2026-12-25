import type {Checker, Type, TypeParameter} from 'typescript/async';
import {isInferTypeNode} from 'typescript/ast';

/** Instantiated fields only need to exclude errors still exposed by TS7. */
export function hasExposedErrorType(checker: Checker, type: Type) {
  return hasWriteIssue(checker, type);
}

/** A setter parameter comes from the declaration and must also be closed. */
export async function isResolvedSetterType(checker: Checker, type: Type) {
  return !(await hasWriteIssue(checker, type, new SetterParameters()));
}

/** @deprecated Use hasExposedErrorType for fields or isResolvedSetterType for setters. */
export async function isResolvedWriteType(
  checker: Checker,
  type: Type,
  role: 'field' | 'setter' = 'setter'
) {
  return role === 'field'
    ? !(await hasExposedErrorType(checker, type))
    : isResolvedSetterType(checker, type);
}

class SetterParameters {
  private readonly symbols = new Set<number>();

  // Conditional types can clone a parameter. Its declaring signature or
  // mapped type still binds the same symbol in this checker snapshot.
  async bind(parameter: TypeParameter) {
    const symbol = await parameter.getSymbol();
    if (symbol) {
      this.symbols.add(symbol.id);
    }
  }

  async binding(parameter: TypeParameter) {
    const symbol = await parameter.getSymbol();
    if (!symbol) {
      return 'unbound';
    }

    if (this.symbols.has(symbol.id)) {
      return 'local';
    }

    const declaration = await symbol.declarations[0]?.resolve();
    return declaration && isInferTypeNode(declaration.parent)
      ? 'infer'
      : 'unbound';
  }
}

async function hasWriteIssue(
  checker: Checker,
  type: Type,
  parameters?: SetterParameters
) {
  const pending = [type];
  const seen = new Set<number>();

  while (pending.length) {
    const current = pending.pop()!;
    if (seen.has(current.id)) {
      continue;
    }
    seen.add(current.id);

    if (current.isErrorType()) {
      return true;
    }

    if (current.isTypeParameter()) {
      if (parameters) {
        const binding = await parameters.binding(current);
        if (binding === 'unbound') {
          return true;
        }

        // The declaring signature or mapped type already queued its constraint.
        if (binding === 'local') {
          continue;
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
      if (parameters) {
        await parameters.bind(await current.getTypeParameter());
      }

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
          if (parameters) {
            await parameters.bind(parameter);
          }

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

  return false;
}
