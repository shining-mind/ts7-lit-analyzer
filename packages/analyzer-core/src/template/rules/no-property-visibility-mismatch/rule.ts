import {defineRule} from '../../rule-engine/context.js';
import {isCallExpression, isDecorator} from 'typescript/ast';
import {identity, nodeAt} from '../../semantics/nodes.js';

export const rule = defineRule({
  id: 'no-property-visibility-mismatch',
  defaults: 'off',
  strict: 'warn',
  requires: ['configurations'],
  create({checks}, report) {
    return {
      async configuration({source, config, field}) {
        if (!field) {
          return;
        }

        const {name, hidden} = field;
        const {attribute} = config;
        const state = config.options.find(
          (option) => option.name === 'state'
        )?.value;
        let internal = state?.kind === 'literal' && state.value === true;
        if (config.origin === 'decorator' && !internal) {
          const decorator = nodeAt(source, config.range);
          const call =
            decorator && isDecorator(decorator)
              ? decorator.expression
              : decorator;
          if (call && isCallExpression(call)) {
            internal =
              (await identity(checks.checker, call.expression))?.symbol.name ===
              'state';
          }
        }

        if (internal ? !hidden : hidden && 'name' in attribute) {
          report({
            range: {start: name.getStart(), end: name.end},
            message: internal
              ? 'Internal state should be private or protected.'
              : 'A public reactive property should be visible.',
          });
        }
      },
    };
  },
});
