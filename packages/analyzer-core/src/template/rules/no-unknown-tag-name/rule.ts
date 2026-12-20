import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-unknown-tag-name',
  defaults: 'off',
  strict: 'warn',

  create({targets}, report) {
    return {
      async element({document, element}) {
        const {tagName: tag, tagRange: range} = element;
        if (
          !range ||
          targets.context.htmlData?.hasTag(tag) ||
          targets.conflict(tag) ||
          targets.component(tag)
        ) {
          return;
        }

        if (
          (await targets.global('HTMLElementTagNameMap')) &&
          !(await targets.instance(tag))
        ) {
          report({document, range, message: `Unknown HTML element <${tag}>.`});
        }
      },
    };
  },
});
