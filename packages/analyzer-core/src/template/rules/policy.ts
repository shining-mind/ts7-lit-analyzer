import type {
  AnalysisIssue,
  DiscoveryOperationOptions,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import type {AnalyzerDiagnostic, SourceRange} from '../../contracts.js';
import type {RegistryView} from '../../registry.js';
import type {RegistrySession} from '../../session.js';
import {settleAll, type BindingContext} from '../binding-context.js';
import type {LitTemplateDocument} from '../lit-document.js';

export type RuleLevel = 'off' | 'warn' | 'error';

export interface RuleContext {
  readonly fileName: string;
  readonly view: RegistryView;
  readonly registry: Pick<RegistrySession, 'memberType' | 'memberWriteType'>;
  readonly checks: BindingContext;
  readonly documents: readonly LitTemplateDocument[];
  readonly options: DiscoveryOperationOptions | undefined;
  readonly candidates: Map<string, Finding[]>;
  enabled(id: string): boolean;
  incomplete(code: string, message: string, range: SourceRange): void;
}

export interface Finding extends Omit<
  AnalyzerDiagnostic,
  'fileName' | 'severity' | 'source'
> {
  document?: LitTemplateDocument;
}

export type Report = (finding: Finding) => void;

export interface RuleDefinition {
  readonly id: string;
  readonly defaults: RuleLevel;
  readonly strict: RuleLevel;
  readonly check?: (
    context: RuleContext,
    report: Report
  ) => void | Promise<void>;
}

export type RuleOptions<Id extends string = string> = {
  strict?: boolean;
  rules?: Partial<Record<Id, RuleLevel>>;
};

export class RulePolicy {
  private readonly active = new Map<
    string,
    RuleDefinition & {severity: AnalyzerDiagnostic['severity']}
  >();

  constructor(
    definitions: readonly RuleDefinition[],
    {strict = false, rules = {}}: RuleOptions
  ) {
    if (typeof strict !== 'boolean')
      throw new TypeError('strict must be boolean.');
    if (!rules || typeof rules !== 'object' || Array.isArray(rules))
      throw new TypeError('rules must be a map of rule levels.');
    const known = new Set<string>();

    for (const definition of definitions) {
      const {id} = definition;
      if (known.has(id)) throw new TypeError(`Duplicate rule: ${id}`);
      known.add(id);
      const level = Object.hasOwn(rules, id)
        ? rules[id]
        : strict
          ? definition.strict
          : definition.defaults;
      if (level === 'off') continue;
      if (level !== 'warn' && level !== 'error')
        throw new TypeError(`Invalid level for rules.${id}`);
      this.active.set(id, {
        ...definition,
        severity: level === 'warn' ? 'warning' : 'error',
      });
    }

    for (const id of Object.keys(rules))
      if (!known.has(id)) throw new TypeError(`Unknown rule: ${id}`);
  }

  enabled(id: string) {
    return this.active.has(id);
  }

  async run(
    input: Omit<RuleContext, 'enabled' | 'incomplete' | 'candidates'>,
    issues: AnalysisIssue[],
    prepare: (context: RuleContext) => Promise<void>
  ) {
    const {fileName} = input;
    const context: RuleContext = {
      ...input,
      candidates: new Map(),
      enabled: (id) => this.enabled(id),
      incomplete(code, message, range) {
        issues.push({code, message, fileName, range});
      },
    };

    const diagnostics: AnalyzerDiagnostic[] = [];
    await prepare(context);
    input.checks.assertCurrent();
    await settleAll(
      [...this.active.values()].map(async ({id, severity, check}) => {
        await check?.(context, ({document, ...finding}) => {
          if (document && isSuppressed(document, finding.range)) return;
          diagnostics.push({...finding, fileName, severity, source: id});
        });
      })
    );

    diagnostics.sort(
      (a, b) =>
        a.range.start - b.range.start ||
        a.range.end - b.range.end ||
        a.source.localeCompare(b.source) ||
        a.message.localeCompare(b.message)
    );

    return diagnostics.filter((item, index) => {
      const previous = diagnostics[index - 1];
      return (
        !previous ||
        previous.range.start !== item.range.start ||
        previous.range.end !== item.range.end ||
        previous.source !== item.source
      );
    });
  }
}

// Nested markers cannot widen an already suppressed subtree. Index only outer
// intervals so repeated findings in a large template avoid a full element scan.
const suppressions = new WeakMap<LitTemplateDocument, SourceRange[]>();

function isSuppressed(document: LitTemplateDocument, range: SourceRange) {
  let intervals = suppressions.get(document);
  if (!intervals) {
    intervals = [];
    const ranges = document.elements
      .flatMap((element) =>
        element.suppressedRange ? [element.suppressedRange] : []
      )
      .sort((a, b) => a.start - b.start);

    for (const item of ranges) {
      if (item.end > (intervals.at(-1)?.end ?? -1)) intervals.push(item);
    }

    suppressions.set(document, intervals);
  }

  let low = 0;
  let high = intervals.length;

  while (low < high) {
    const middle = (low + high) >>> 1;
    if (intervals[middle].start <= range.start) low = middle + 1;
    else high = middle;
  }

  return low > 0 && intervals[low - 1].end >= range.end;
}
