import {SymbolFlags} from 'typescript/async';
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
  const source = await checks.program.getSourceFile(config.fileName);
  const node = source && nodeAt(source, option.range);
  if (!node) return;
  const symbol = await checks.checker.getSymbolAtLocation(node);
  const global = await checks.checker.resolveName(name, SymbolFlags.Value);
  return symbol && global?.id === symbol.id ? name : undefined;
}
