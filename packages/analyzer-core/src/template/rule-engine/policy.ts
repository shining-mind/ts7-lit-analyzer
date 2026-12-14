import type {Requirement, RuleDefinition, RuleLevel} from './context.js';
import type {AnalyzerDiagnostic} from '../../contracts.js';

export type {RuleLevel} from './context.js';

export type RuleOptions<Id extends string = string> = {
  strict?: boolean;
  rules?: Partial<Record<Id, RuleLevel>>;
};

export class RulePolicy {
  readonly active: readonly ActiveRule[];
  private readonly requirements = new Set<Requirement>();

  constructor(
    definitions: readonly RuleDefinition[],
    {strict = false, rules = {}}: RuleOptions
  ) {
    if (typeof strict !== 'boolean')
      throw new TypeError('strict must be boolean.');
    if (!rules || typeof rules !== 'object' || Array.isArray(rules))
      throw new TypeError('rules must be a map of rule levels.');
    const active: ActiveRule[] = [];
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
      for (const requirement of definition.requires ?? [])
        this.requirements.add(requirement);
      active.push({
        ...definition,
        severity: level === 'warn' ? 'warning' : 'error',
      });
    }

    for (const id of Object.keys(rules))
      if (!known.has(id)) throw new TypeError(`Unknown rule: ${id}`);

    this.active = active;
  }

  needs(requirement: Requirement) {
    return this.requirements.has(requirement);
  }
}

interface ActiveRule extends RuleDefinition {
  severity: AnalyzerDiagnostic['severity'];
}
