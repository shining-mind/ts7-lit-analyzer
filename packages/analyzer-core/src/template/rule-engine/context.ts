import type {SemanticInput, SemanticContext} from '../semantics/context.js';
import type {
  LitElementRecord,
  LitBindingRecord,
  LitTemplateDocument,
} from '../lit-document.js';
import type {Configuration, Registration} from '../semantics/declarations.js';
import type {Part, ValueFacts} from '../semantics/parts.js';
import type {Report} from './reporting.js';

export interface RuleInput extends SemanticInput {
  readonly fileName: string;
  readonly documents: readonly LitTemplateDocument[];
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
  value?(part: Part, facts: ValueFacts): Visit;
}

export type RuleLevel = 'off' | 'warn' | 'error';
export type Requirement = 'configurations' | 'events' | 'slots';

export interface RuleDefinition {
  readonly id: string;
  readonly defaults: RuleLevel;
  readonly strict: RuleLevel;
  readonly requires?: readonly Requirement[];
  /** A new set of visitors for each file and snapshot. */
  create?(context: RuleContext, report: Report): Visitors;
}

export function defineRule<const Id extends string>(
  definition: RuleDefinition & {
    id: Id;
    create: NonNullable<RuleDefinition['create']>;
  }
) {
  return definition;
}
