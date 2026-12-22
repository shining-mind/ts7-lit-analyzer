import type {SemanticInput, SemanticContext} from '../semantics/context.js';
import type {
  LitElementRecord,
  LitBindingRecord,
  LitTemplateDocument,
} from '../lit-document.js';
import type {Configuration, Registration} from '../semantics/declarations.js';
import type {Part, ValueFacts} from '../semantics/parts.js';
import type {AttributeFacts} from '../semantics/attributes.js';
import type {CssTemplateDocument} from '../css-document.js';
import type {Finding, Report} from './reporting.js';

export interface RuleInput extends SemanticInput {
  readonly fileName: string;
  readonly documents: readonly LitTemplateDocument[];
  readonly cssDocuments: readonly CssTemplateDocument[];
}

export type RuleContext = RuleInput & SemanticContext;

export interface ElementContext {
  document: LitTemplateDocument;
  element: LitElementRecord;
  parent: LitElementRecord | undefined;
  slot: LitBindingRecord | undefined;
}

type Visit = void | Promise<void>;

export interface Visitors {
  file?(): Visit;
  configuration?(field: Configuration): Visit;
  registration?(registration: Registration): Visit;
  element?(entry: ElementContext): Visit;
  binding?(part: Part): Visit;
  write?(part: Part): Visit;
  value?(part: Part, facts: ValueFacts): Visit;
}

export type RuleLevel = 'off' | 'warn' | 'error';
export type Requirement = 'configurations' | 'events' | 'slots';

/** Synchronous, ordered checks. A match excludes fallback diagnostics even when muted. */
export interface PartChecks {
  syntax(part: Part): Finding | undefined;
  directive(part: Part, name: string, arity: number): Finding | undefined;
  attribute(part: Part, facts: AttributeFacts): Finding | undefined;
}

export interface RuleDefinition extends Partial<PartChecks> {
  readonly id: string;
  readonly defaults: RuleLevel;
  readonly strict: RuleLevel;
  readonly requires?: readonly Requirement[];
  /** A new set of visitors for each file and snapshot. */
  create?(context: RuleContext, report: Report): Visitors;
}

type AtLeastOne<T> = {[K in keyof T]: Pick<T, K>}[keyof T];

export function defineRule<const Id extends string>(
  definition: RuleDefinition & {id: Id} & (
      {create: NonNullable<RuleDefinition['create']>} | AtLeastOne<PartChecks>
    )
) {
  return definition;
}
