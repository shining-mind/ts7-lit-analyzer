import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-unclosed-tag',
  defaults: 'warn',
  strict: 'error',

  create(_, report) {
    return {
      element({document, element}) {
        if (
          element.tagRange &&
          !element.endTagRange &&
          !optionalOrVoid.has(element.tagName) &&
          !document.hasUnfinishedMarkup &&
          !element.selfClosing
        ) {
          report({
            document,
            range: element.tagRange,
            message: `Missing closing tag for <${element.tagName}>.`,
          });
        }
      },
    };
  },
});

const optionalOrVoid = new Set(
  'area base br col embed hr img input link meta param source track wbr html head body li dt dd p rt rp optgroup option colgroup thead tbody tfoot tr td th'.split(
    ' '
  )
);
