import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-legacy-attribute',
  defaults: 'off',
  strict: 'off',

  syntax({document, binding, name, range}) {
    if (binding.kind !== 'attribute') {
      return;
    }

    const polymerValue =
      binding.shape === 'static' &&
      /\{\{[^}]+\}\}|\[\[[^\]]+\]\]/.test(binding.strings?.[0] ?? '');
    if (!polymerValue && !/[?$]$/.test(name)) {
      return;
    }

    return {document, range, message: `Use Lit binding syntax for '${name}'.`};
  },
});
