import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-invalid-css',
  defaults: 'warn',
  strict: 'error',
  create({cssDocuments, documents, view}, report) {
    return {
      async file() {
        if (!cssDocuments.length) return;
        const {cssFindings} = await import('../../css-service.js');
        for (const style of cssDocuments) {
          const document =
            style.origin === 'style'
              ? documents.find(
                  (item) =>
                    item.templateRange.start === style.templateRange.start
                )
              : undefined;
          for (const finding of cssFindings(style, view)) {
            report(document ? {...finding, document} : finding);
          }
        }
      },
    };
  },
});
