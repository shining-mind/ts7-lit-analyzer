import type {LitBindingRecord} from '../../lit-document.js';
import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-invalid-directive-binding',
  defaults: 'error',
  strict: 'error',

  directive({document, binding, range}, name, arity) {
    if (allowsDirective(name, arity, binding)) {
      return;
    }

    return {
      document,
      range,
      message: 'Invalid directive placement or argument count.',
    };
  },
});

const childOnly = new Set([
  'repeat',
  'unsafeHTML',
  'unsafeSVG',
  'unsafeMathML',
  'templateContent',
  'asyncAppend',
]);

function allowsDirective(
  name: string,
  arity: number,
  binding: LitBindingRecord
) {
  const {kind, shape, expressionRanges} = binding;
  if (name === 'ref') {
    return kind === 'element' && arity === 1;
  }

  if (name === 'live') {
    return (
      ['property', 'attribute', 'boolean-attribute'].includes(kind) &&
      shape === 'expression-only' &&
      arity === 1
    );
  }

  if (name === 'classMap' || name === 'styleMap') {
    return (
      kind === 'attribute' &&
      binding.name?.toLowerCase() === name.slice(0, -3) &&
      expressionRanges.length === 1 &&
      arity === 1
    );
  }

  if (!childOnly.has(name)) {
    return true;
  }

  if (kind !== 'child') {
    return false;
  }

  switch (name) {
    case 'repeat':
      return arity === 2 || arity === 3;
    case 'asyncAppend':
      return arity === 1 || arity === 2;
    default:
      return arity === 1;
  }
}
