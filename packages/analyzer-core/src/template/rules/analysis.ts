import {checkDeclarations} from './declarations.js';
import {checkNames} from './names.js';
import {checkImports} from './imports.js';
import {checkBinding} from './parts.js';
import {Targets} from './targets.js';
import {settleAll} from '../binding-context.js';
import type {LitBindingRecord, LitTemplateDocument} from '../lit-document.js';
import type {RuleContext} from './policy.js';
import {candidate} from './builtins.js';

const optionalOrVoid = new Set(
  'area base br col embed hr img input link meta param source track wbr html head body li dt dd p rt rp optgroup option colgroup thead tbody tfoot tr td th'.split(
    ' '
  )
);

export async function prepareFindings(context: RuleContext) {
  const targets = new Targets(context);
  const work: Promise<void>[] = [checkDeclarations(targets)];
  if (context.enabled('no-missing-import')) work.push(checkImports(targets));

  for (const document of context.documents) {
    if (document.hasStaticValueUncertainty) continue;
    if (
      context.enabled('no-unknown-tag-name') ||
      context.enabled('no-unknown-slot') ||
      context.enabled('no-unknown-event')
    )
      work.push(checkNames(targets, document));

    for (const element of document.elements) {
      if (
        element.tagRange &&
        !element.endTagRange &&
        !optionalOrVoid.has(element.tagName) &&
        !document.hasUnfinishedMarkup &&
        !element.selfClosing
      ) {
        candidate(context, 'no-unclosed-tag', {
          document,
          range: element.tagRange,
          message: `Missing closing tag for <${element.tagName}>.`,
        });
      }
    }

    for (const binding of document.bindings) {
      if (
        binding.shape === 'unknown' ||
        (binding.kind === 'child' && binding.elementTagName === 'style')
      )
        continue;
      if (!structuralFailure(context, document, binding))
        work.push(checkBinding(targets, document, binding));
    }
  }

  await settleAll(work);
}

function structuralFailure(
  context: RuleContext,
  document: LitTemplateDocument,
  binding: LitBindingRecord
) {
  const {kind, shape, name, nameRange: range, strings} = binding;
  if (kind === 'child' || kind === 'element') return false;
  if (!range || !name) return true;
  const location = {document, range};
  if (shape === 'static' && kind !== 'attribute') {
    candidate(context, 'no-expressionless-property-binding', {
      ...location,
      message: `Binding '${name}' requires an expression.`,
    });

    return true;
  }

  if (shape === 'mixed' && /^["'}]$/.test(strings?.at(-1) ?? '')) {
    candidate(context, 'no-unintended-mixed-binding', {
      ...location,
      message: `Unexpected text after the expression in '${name}'.`,
    });

    return true;
  }

  if (
    kind === 'attribute' &&
    (/[?$]$/.test(name) ||
      (shape === 'static' &&
        /\{\{[^}]+\}\}|\[\[[^\]]+\]\]/.test(strings?.[0] ?? '')))
  ) {
    candidate(context, 'no-legacy-attribute', {
      ...location,
      message: `Use Lit binding syntax for '${name}'.`,
    });

    return true;
  }

  if (kind !== 'attribute' && shape === 'mixed') {
    context.incomplete(
      'unsupported-mixed-binding',
      `Mixed '${kind}' values require a single expression.`,
      range
    );

    return true;
  }

  return false;
}
