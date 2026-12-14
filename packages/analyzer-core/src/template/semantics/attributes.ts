import {
  TypeFlags,
  isLiteralType,
  type Checker,
  type Type,
} from 'typescript/async';
import {acceptsBoolean} from '../lit-binding.js';
import type {AttributeTarget} from './targets.js';
import type {Outcome} from './values.js';
import type {LitBindingRecord} from '../lit-document.js';

// The keyword `object` has a different TS7 flag from structural object types.
const objectFlags = TypeFlags.Object | TypeFlags.NonPrimitive;
export const structuredValueFlags =
  objectFlags | TypeFlags.ESSymbol | TypeFlags.UniqueESSymbol;

const stringFlags = TypeFlags.String | TypeFlags.StringLiteral;
const preservedFlags = {
  String: stringFlags,
  Number: TypeFlags.Number | TypeFlags.NumberLiteral,
  Boolean: 0,
};

export interface AttributeFacts {
  kind: 'attribute';
  target: AttributeTarget;
  sources: readonly Type[];
  present: readonly Type[];
  text: readonly string[];
  dynamic: readonly Type[];
  comparisons: readonly {source: Type; assignable: boolean}[];
  finite: boolean;
  objectTarget: boolean;
}

/** Preserve typed writes and reconstruct only text supported by the source. */
export async function attributeFacts(
  target: AttributeTarget,
  binding: LitBindingRecord,
  segments: Outcome[][],
  checker: Checker,
  incomplete: () => void
): Promise<AttributeFacts | undefined> {
  const {conversion: mode, type} = target;
  const {strings, shape} = binding;
  if (
    !strings ||
    strings.length !== segments.length + 1 ||
    !mode ||
    (target.config && !type) ||
    mode === 'Object' ||
    mode === 'Array' ||
    (mode === 'Boolean' && type && !(await acceptsBoolean(type)))
  ) {
    incomplete();
    return;
  }

  let options: readonly Type[] = [];
  if (type?.isUnionType()) {
    options = await type.getTypes();
  } else if (type) {
    options = [type];
  }

  const present = options.filter(
    (value) => !(value.flags & (TypeFlags.Null | TypeFlags.Undefined))
  );

  const finite =
    !!target.keywords ||
    (present.length > 0 &&
      present.every(
        (item) =>
          !!(item.flags & (TypeFlags.StringLiteral | TypeFlags.NumberLiteral))
      ));
  const objectTarget =
    present.length > 0 && present.every((item) => !!(item.flags & objectFlags));
  const sources: Type[] = [];
  const text: string[] = [];
  const dynamic: Type[] = [];
  const comparisons: {source: Type; assignable: boolean}[] = [];
  const preserved = preservedFlags[mode];
  const direct =
    shape === 'expression-only' &&
    present.some((part) => part.flags & preserved);
  const needsText = mode === 'Number' || finite;
  const concatenate = segments.length > 1 && needsText;
  let prefix = strings[0];
  let uncertain = false;

  if (!segments.length) {
    text.push(prefix);
  }

  for (const [index, values] of segments.entries()) {
    let appended = false;
    for (const item of values) {
      if (typeof item === 'string') {
        if (item === 'noChange' && shape === 'mixed') {
          uncertain = true;
        }

        continue;
      }

      if ('payload' in item || item.flags & (TypeFlags.Never | TypeFlags.Any)) {
        continue;
      }

      sources.push(item);
      if (
        mode === 'Boolean' ||
        objectTarget ||
        item.flags &
          (TypeFlags.Null |
            TypeFlags.Undefined |
            TypeFlags.Void |
            structuredValueFlags) ||
        (!target.acceptsBooleanText &&
          item.flags & (TypeFlags.Boolean | TypeFlags.BooleanLiteral))
      ) {
        continue;
      }

      if (type && direct && item.flags & preserved) {
        comparisons.push({
          source: item,
          assignable: await checker.isTypeAssignableTo(item, type),
        });
      } else if (isLiteralType(item)) {
        if (segments.length === 1) {
          text.push(strings[0] + String(item.value) + strings[1]);
        } else if (concatenate && !uncertain && values.length === 1) {
          prefix += String(item.value) + strings[index + 1];
          appended = true;
        }
      } else if (shape === 'mixed') {
        if (finite || (mode === 'Number' && !(item.flags & TypeFlags.Number))) {
          uncertain = true;
        }
      } else {
        dynamic.push(item);
      }
    }

    if (concatenate && !appended) {
      uncertain = true;
    }
  }

  if (concatenate && !uncertain) {
    text.push(prefix);
  }

  if (
    uncertain ||
    (text.length &&
      type &&
      mode === 'String' &&
      !objectTarget &&
      !finite &&
      !present.some((item) => item.flags & (TypeFlags.Any | stringFlags)))
  ) {
    incomplete();
  }

  return {
    kind: 'attribute',
    target,
    sources,
    present,
    text,
    dynamic,
    comparisons,
    finite,
    objectTarget,
  };
}
