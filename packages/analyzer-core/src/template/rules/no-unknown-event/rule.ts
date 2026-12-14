import {defineRule} from '../../rule-engine/context.js';
import {AnalysisCapability} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {findEvent, optionalMetadataCoverage} from '../../../registry.js';

export const rule = defineRule({
  id: 'no-unknown-event',
  defaults: 'off',
  strict: 'off',
  requires: ['events'],
  create({targets}, report) {
    return {
      async binding({document, binding, tag, range, name}) {
        if (
          binding.kind !== 'event-listener' ||
          binding.shape !== 'expression-only'
        )
          return;
        const component = targets.component(tag);
        if (component) {
          if (
            findEvent(component, name) ||
            optionalMetadataCoverage(component, AnalysisCapability.events) !==
              'documented'
          )
            return;
        } else if (!(await targets.instance(tag))) return;
        const events = await targets.global('HTMLElementEventMap');
        if (events && !(await events.getProperty(name)))
          report({document, range, message: `Unknown event '${name}'.`});
      },
    };
  },
});
