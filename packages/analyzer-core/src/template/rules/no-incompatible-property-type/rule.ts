import {defineRule} from '../../rule-engine/context.js';
import {
  conversion,
  incompatibleConversion,
} from '../../semantics/conversion.js';

export const rule = defineRule({
  id: 'no-incompatible-property-type',
  defaults: 'warn',
  strict: 'error',
  requires: ['configurations'],
  create(context, report) {
    return {
      async configuration({record, config, field}) {
        if (!field || !('name' in config.attribute)) {
          return;
        }

        const {name} = field;
        const mode = await conversion(context.checks, config);
        if (!mode) {
          return;
        }

        const read = await context.registry.memberType(
          record.declarationEvidence.id,
          config.memberName,
          context.options
        );

        if (!read) {
          return;
        }

        const type = await context.checks.member(read.reference);
        if (await incompatibleConversion(type, mode, context.checks.checker)) {
          report({
            range: config.options.find((option) => option.name === 'type')
              ?.range ?? {start: name.getStart(), end: name.end},
            message: `The ${mode} converter does not match '${config.memberName}'.`,
          });
        }
      },
    };
  },
});
