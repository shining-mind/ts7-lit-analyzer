import type {AnalysisIssue} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {settleAll} from '../binding-context.js';
import type {LitBindingRecord, LitElementRecord} from '../lit-document.js';
import {configurations, registrations} from '../semantics/declarations.js';
import {inspectValue, partFor, type Part} from '../semantics/parts.js';
import {Targets} from '../semantics/targets.js';
import type {RuleContext, RuleInput, Visitors} from './context.js';
import type {RuleCheck, RulePolicy} from './policy.js';
import {Reporter, type Finding} from './reporting.js';

function firstMatch<Args extends unknown[]>(
  checks: readonly RuleCheck<(...args: Args) => Finding | undefined>[],
  reporter: Reporter
) {
  const handlers = checks.map(({check, id, severity}) => ({
    check,
    report: severity && reporter.forRule(id, severity),
  }));

  return (...args: Args) => {
    for (const {check, report} of handlers) {
      const finding = check(...args);
      if (finding) {
        report?.(finding);
        return true;
      }
    }

    return false;
  };
}

export async function runRules(
  policy: RulePolicy,
  input: RuleInput,
  issues: AnalysisIssue[]
) {
  const {fileName, checks} = input;
  const reporter = new Reporter(fileName);
  const context: RuleContext = {
    ...input,
    targets: new Targets(input),
    incomplete(code, message, range) {
      issues.push({code, message, fileName, range});
    },
  };

  const visitors: Visitors[] = [];
  for (const rule of policy.active) {
    if (rule.create) {
      visitors.push(
        rule.create(context, reporter.forRule(rule.id, rule.severity))
      );
    }
  }

  const checkSyntax = firstMatch(policy.syntax, reporter);
  const checkDirective = firstMatch(policy.directive, reporter);
  const checkAttribute = firstMatch(policy.attribute, reporter);
  const writes = visitors.flatMap((v) => v.write ?? []);
  const elements = visitors.flatMap((v) => v.element ?? []);
  const bindings = visitors.flatMap((v) => v.binding ?? []);
  const values = visitors.flatMap((v) => v.value ?? []);
  const work: Promise<void>[] = [visitDeclarations(context, visitors)];

  function track(task: void | Promise<void>) {
    if (task) {
      work.push(task);
    }
  }

  async function visitValue(part: Part) {
    const facts = await inspectValue(context, part, checkDirective);
    if (!facts) {
      return;
    }

    if (facts.kind === 'attribute') {
      checkAttribute(part, facts);
    }

    for (const visit of values) {
      const pending = visit(part, facts);
      if (pending) {
        await pending;
      }
    }
  }

  try {
    for (const visitor of visitors) {
      track(visitor.file?.());
    }

    for (const document of input.documents) {
      if (document.hasStaticValueUncertainty) {
        continue;
      }

      const slots = policy.needs('slots')
        ? new Map<string, LitBindingRecord>()
        : undefined;
      const parents = slots ? new Map<string, LitElementRecord>() : undefined;

      for (const binding of document.bindings) {
        if (
          slots &&
          binding.kind === 'attribute' &&
          binding.elementId &&
          binding.name?.toLowerCase() === 'slot'
        ) {
          slots.set(binding.elementId, binding);
        }

        const part = partFor(document, binding);
        if (!part) {
          continue;
        }

        for (const visit of bindings) {
          track(visit(part));
        }

        if (checkSyntax(part)) {
          continue;
        }

        if (
          binding.shape === 'mixed' &&
          binding.kind !== 'attribute' &&
          binding.kind !== 'child' &&
          binding.kind !== 'element'
        ) {
          context.incomplete(
            'unsupported-mixed-binding',
            `Mixed '${binding.kind}' values require a single expression.`,
            part.range
          );
          continue;
        }

        for (const visit of writes) {
          track(visit(part));
        }

        work.push(visitValue(part));
      }

      for (const element of document.elements) {
        parents?.set(element.elementId, element);
        const entry = {
          document,
          element,
          parent: element.parentId ? parents?.get(element.parentId) : undefined,
          slot: slots?.get(element.elementId),
        };

        for (const visit of elements) {
          track(visit(entry));
        }
      }
    }
  } catch (error) {
    // A synchronous visitor can fail after another visitor has started native work.
    work.push(Promise.reject(error));
  }

  await settleAll(work);
  checks.assertCurrent();
  return reporter.finish();
}

async function visitDeclarations(
  {targets, checks}: RuleContext,
  visitors: Visitors[]
) {
  const fields = visitors.flatMap((v) => v.configuration ?? []);
  const tags = visitors.flatMap((v) => v.registration ?? []);
  if (!fields.length && !tags.length) {
    return;
  }

  const source = await checks.source();
  if (!source || source.isDeclarationFile) {
    return;
  }

  if (fields.length) {
    for (const field of configurations(targets, source)) {
      for (const visit of fields) {
        await visit(field);
      }
    }
  }

  if (tags.length) {
    for await (const tag of registrations(targets, source)) {
      for (const visit of tags) {
        await visit(tag);
      }
    }
  }
}
