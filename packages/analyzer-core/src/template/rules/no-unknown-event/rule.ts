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
          targets.context.htmlData?.hasEvent(tag, name) ||
          binding.shape !== 'expression-only'
        ) {
          return;
        }

        const component = targets.component(tag);
        if (component) {
          const coverage = optionalMetadataCoverage(
            component,
            AnalysisCapability.events
          );
          if (coverage !== 'documented' || findEvent(component, name)) {
            return;
          }
        } else {
          const element = await targets.instance(tag);
          if (!element) {
            return;
          }
        }

        const events = await targets.global('HTMLElementEventMap');
        if (events && !(await events.getProperty(name))) {
          report({document, range, message: `Unknown event '${name}'.`});
        }
      },
    };
  },
});
