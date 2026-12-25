import {readProgramSource} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {
  SymbolFlags,
  TypeFlags,
  type Type,
  type Checker,
} from 'typescript/async';
import type {MemberConfiguration} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import type {BindingContext} from '../binding-context.js';
import {nodeAt} from './nodes.js';

export type Conversion = 'Boolean' | 'Number' | 'String' | 'Array' | 'Object';

export async function conversion(
  checks: BindingContext,
  config: MemberConfiguration
): Promise<Conversion | undefined> {
  const converter = config.options.find(
    (option) => option.name === 'converter'
  )?.value;
  if (
    converter &&
    (converter.kind !== 'object' ||
      converter.incomplete ||
      converter.keys.includes('fromAttribute'))
  )
    return;
  const option = config.options.find((item) => item.name === 'type');
  if (!option) return 'String';
  if (option.value.kind !== 'reference') return;
  const {name} = option.value;
  if (
    name !== 'String' &&
    name !== 'Number' &&
    name !== 'Boolean' &&
    name !== 'Array' &&
    name !== 'Object'
  )
    return;
  if (config.supplemental) return name;
  const source = await readProgramSource(checks.program, config.fileName);
  const node = source && nodeAt(source, option.range);
  if (!node) return;
  const symbol = await checks.checker.getSymbolAtLocation(node);
  const global = await checks.checker.resolveName(name, SymbolFlags.Value);
  return symbol && global?.id === symbol.id ? name : undefined;
}

export async function incompatibleConversion(
  type: Type,
  mode: Conversion,
  checker: Checker
) {
  const types = type.isUnionType() ? await type.getTypes() : [type];
  let known = false;

  for (const item of types) {
    if (item.flags & (TypeFlags.Null | TypeFlags.Undefined)) continue;
    if (
      item.isErrorType() ||
      item.flags & (TypeFlags.Any | TypeFlags.Unknown | TypeFlags.Never) ||
      item.isTypeParameter()
    ) {
      return false;
    }

    if (mode === 'Array' && item.isTupleType()) {
      return false;
    }

    const family =
      item.flags & (TypeFlags.String | TypeFlags.StringLiteral)
        ? 'String'
        : item.flags & (TypeFlags.Number | TypeFlags.NumberLiteral)
          ? 'Number'
          : item.flags & (TypeFlags.Boolean | TypeFlags.BooleanLiteral)
            ? 'Boolean'
            : (await checker.isArrayType(item))
              ? 'Array'
              : 'Object';
    if (mode === family) return false;
    known = true;
  }

  return known;
}
