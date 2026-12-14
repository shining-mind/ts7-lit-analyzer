import {TypeFlags, isLiteralType, type Checker} from 'typescript/async';
import {acceptsBoolean} from '../lit-binding.js';
import type {AttributeTarget} from './targets.js';
import type {Outcome} from './values.js';
import type {LitBindingRecord} from '../lit-document.js';

export type Problem =
  'nullable' | 'boolean' | 'complex' | 'type' | 'incomplete';

export async function attributeProblems(
  target: AttributeTarget,
  binding: LitBindingRecord,
  segments: Outcome[][],
  checker: Checker
) {
  const problems = new Set<Problem>();
  const {conversion: mode, type} = target;

  const strings = binding.strings;
  if (!strings || strings.length !== segments.length + 1)
    return problems.add('incomplete');
  if (segments.some((values) => values.length === 1 && values[0] === 'nothing'))
    return problems;
  if (!mode || (target.config && !type)) return problems.add('incomplete');
  if (mode === 'Object' || mode === 'Array') return problems.add('incomplete');
  if (mode === 'Boolean' && type && !(await acceptsBoolean(type)))
    return problems.add('incomplete');
  const options = type?.isUnionType()
    ? await type.getTypes()
    : type
      ? [type]
      : [];
  const present = options.filter(
    (value) => !(value.flags & (TypeFlags.Null | TypeFlags.Undefined))
  );

  const hasLiteralType =
    present.length > 0 &&
    present.every(
      (item) =>
        !!(item.flags & (TypeFlags.StringLiteral | TypeFlags.NumberLiteral))
    );

  const finite = !!target.keywords || hasLiteralType;
  const complex =
    present.length > 0 &&
    present.every((item) => !!(item.flags & TypeFlags.Object));
  const validate = (text: string) => {
    if (mode === 'Boolean') {
      if (text !== '') problems.add('boolean');
    } else if (complex) problems.add('complex');
    else if (mode === 'Number' && !Number.isFinite(Number(text)))
      problems.add('type');
    else if (target.keywords && !target.keywords.has(text.toLowerCase()))
      problems.add('type');
    else if (
      hasLiteralType &&
      !present.some(
        (item) =>
          isLiteralType(item) &&
          item.value === (mode === 'Number' ? Number(text) : text)
      )
    )
      problems.add('type');
    else if (
      type &&
      mode === 'String' &&
      !present.some(
        (item) =>
          item.flags &
          (TypeFlags.Any | TypeFlags.String | TypeFlags.StringLiteral)
      )
    )
      problems.add('incomplete');
  };

  if (!segments.length) validate(strings[0]);
  let prefix = strings[0];

  for (const [index, values] of segments.entries()) {
    let fixed: string | undefined;

    for (const item of values) {
      if (typeof item === 'string') {
        if (item === 'noChange' && binding.shape === 'mixed')
          problems.add('incomplete');
        continue;
      }

      if (item.flags & (TypeFlags.Never | TypeFlags.Any)) continue;
      if (
        item.flags &
        (TypeFlags.Null | TypeFlags.Undefined | TypeFlags.Void)
      ) {
        problems.add('nullable');
        continue;
      }

      if (
        mode === 'Boolean' &&
        isLiteralType(item) &&
        item.value === '' &&
        binding.shape === 'expression-only'
      )
        continue;
      if (
        mode === 'Boolean' ||
        (!target.acceptsBooleanText &&
          item.flags & (TypeFlags.Boolean | TypeFlags.BooleanLiteral))
      ) {
        problems.add('boolean');
        continue;
      }

      if (
        complex ||
        item.flags &
          (TypeFlags.Object | TypeFlags.ESSymbol | TypeFlags.UniqueESSymbol)
      ) {
        problems.add('complex');
        continue;
      }
      // When the conversion preserves the expression, compare the actual checker types.
      if (
        type &&
        binding.shape === 'expression-only' &&
        !complex &&
        ((mode === 'String' &&
          item.flags & (TypeFlags.String | TypeFlags.StringLiteral) &&
          present.some(
            (part) => part.flags & (TypeFlags.String | TypeFlags.StringLiteral)
          )) ||
          (mode === 'Number' &&
            item.flags & (TypeFlags.Number | TypeFlags.NumberLiteral) &&
            present.some(
              (part) =>
                part.flags & (TypeFlags.Number | TypeFlags.NumberLiteral)
            )))
      ) {
        if (!(await checker.isTypeAssignableTo(item, type)))
          problems.add('type');
        continue;
      }

      if (isLiteralType(item)) {
        fixed = String(item.value);
        if (segments.length === 1)
          validate(prefix + fixed + strings[index + 1]);
      } else if (
        finite ||
        (mode === 'Number' && !(item.flags & TypeFlags.Number))
      ) {
        problems.add(binding.shape === 'mixed' ? 'incomplete' : 'type');
      }
    }

    if (segments.length > 1 && (mode === 'Number' || finite)) {
      if (fixed === undefined || values.length !== 1)
        problems.add('incomplete');
      prefix += (fixed ?? '') + strings[index + 1];
    }
  }

  if (segments.length > 1 && (mode === 'Number' || finite) && !problems.size)
    validate(prefix);
  return problems;
}
