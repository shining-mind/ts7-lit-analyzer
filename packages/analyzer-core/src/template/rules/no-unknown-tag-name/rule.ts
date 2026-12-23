import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-unknown-tag-name',
  defaults: 'off',
  strict: 'warn',

  create({targets: root}, report) {
    return {
      async element({document, element}) {
        const targets = root.forNamespace(element.namespace);
        const {tagName: tag, tagRange: range} = element;
        if (
          !range ||
          (!targets.svg && targets.context.htmlData?.hasTag(tag)) ||
          targets.conflict(tag) ||
          targets.component(tag)
        ) {
          return;
        }

        if ((await targets.elementMap()) && !(await targets.instance(tag))) {
          report({
            document,
            range,
            message: `Unknown ${targets.svg ? 'SVG' : 'HTML'} element <${tag}>.`,
          });
        }
      },
    };
  },
});
