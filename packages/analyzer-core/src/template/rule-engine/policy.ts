import type {
  PartChecks,
  Requirement,
  RuleDefinition,
  RuleLevel,
} from './context.js';
import type {AnalyzerDiagnostic} from '../../contracts.js';

export type {RuleLevel} from './context.js';

export type RuleOptions<Id extends string = string> = {
  strict?: boolean;
  rules?: Partial<Record<Id, RuleLevel>>;
};

export interface RuleCheck<Check> {
  id: string;
  check: Check;
  severity: AnalyzerDiagnostic['severity'] | undefined;
}

export class RulePolicy {
  readonly syntax: RuleCheck<PartChecks['syntax']>[] = [];
  readonly directive: RuleCheck<PartChecks['directive']>[] = [];
  readonly attribute: RuleCheck<PartChecks['attribute']>[] = [];
  readonly active: readonly ActiveRule[];
  private readonly requirements = new Set<Requirement>();

  constructor(
    definitions: readonly RuleDefinition[],
    {strict = false, rules = {}}: RuleOptions
  ) {
    if (typeof strict !== 'boolean') {
      throw new TypeError('strict must be boolean.');
    }

    if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
      throw new TypeError('rules must be a map of rule levels.');
    }

    const active: ActiveRule[] = [];
    const known = new Set<string>();

    for (const definition of definitions) {
      const {id} = definition;
      if (known.has(id)) {
        throw new TypeError(`Duplicate rule: ${id}`);
      }

      known.add(id);
      const profile = strict ? definition.strict : definition.defaults;
      const level = Object.hasOwn(rules, id) ? rules[id] : profile;
      if (level !== 'off' && level !== 'warn' && level !== 'error') {
        throw new TypeError(`Invalid level for rules.${id}`);
      }

      // A muted check still prevents another rule from claiming the same failure.
      let severity: AnalyzerDiagnostic['severity'] | undefined;
      if (level === 'warn') {
        severity = 'warning';
      } else if (level === 'error') {
        severity = 'error';
      }

      if (definition.syntax) {
        this.syntax.push({id, severity, check: definition.syntax});
      }

      if (definition.directive) {
        this.directive.push({id, severity, check: definition.directive});
      }

      if (definition.attribute) {
        this.attribute.push({id, severity, check: definition.attribute});
      }

      if (!severity) {
        continue;
      }

      for (const requirement of definition.requires ?? []) {
        this.requirements.add(requirement);
      }

      active.push({...definition, severity});
    }

    for (const id of Object.keys(rules)) {
      if (!known.has(id)) {
        throw new TypeError(`Unknown rule: ${id}`);
      }
    }

    this.active = active;
  }

  needs(requirement: Requirement) {
    return this.requirements.has(requirement);
  }
}

interface ActiveRule extends RuleDefinition {
  severity: AnalyzerDiagnostic['severity'];
}
