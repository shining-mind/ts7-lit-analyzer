import {defineRule} from '../../rule-engine/context.js';
import {AnalysisCapability} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {findSlot, optionalMetadataCoverage} from '../../../registry.js';

export const rule = defineRule({
  id: 'no-unknown-slot',
  defaults: 'off',
  strict: 'warn',
  requires: ['slots'],
  create({targets}, report) {
    return {
      element({document, element, parent, slot}) {
        const range = element.tagRange;
        if (!range || !parent || parent.namespace === 'svg') {
          return;
        }

        const component = targets.component(parent.tagName);
        if (
          !component ||
          optionalMetadataCoverage(component, AnalysisCapability.slots) !==
            'documented'
        ) {
          return;
        }

        if (slot && slot.shape !== 'static') {
          return;
        }

        const name = slot?.strings?.[0] ?? '';
        if (!findSlot(component, name)) {
          report({
            document,
            range: slot?.valueRange ?? range,
            message: name
              ? `Unknown slot '${name}'.`
              : 'No default slot is documented.',
          });
        }
      },
    };
  },
});
