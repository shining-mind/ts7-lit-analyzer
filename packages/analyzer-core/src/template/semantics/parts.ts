import {TypeFlags, type Type} from 'typescript/async';
import {
  acceptsBoolean,
  classifyBooleanSource,
  eventListenerCompatibility,
} from '../lit-binding.js';
import type {LitBindingRecord, LitTemplateDocument} from '../lit-document.js';
import type {SemanticContext} from './context.js';
import type {Targets} from './targets.js';
import type {SourceRange} from '../../contracts.js';
import {outcomes} from './values.js';
import {attributeProblems, type Problem} from './attributes.js';
import {settleAll} from '../binding-context.js';

export interface Part {
  document: LitTemplateDocument;
  binding: LitBindingRecord;
  name: string;
  tag: string;
  range: SourceRange;
  syntax: ReturnType<typeof syntaxOf>;
}

// Classify syntax before dispatch so disabling a structural diagnostic
// cannot make an unreliable write eligible for a value check.
function syntaxOf({kind, shape, strings, name = ''}: LitBindingRecord) {
  if (kind === 'child' || kind === 'element') return 'valid';
  if (shape === 'static' && kind !== 'attribute') return 'expressionless';
  if (shape === 'mixed' && /^["'}]$/.test(strings?.at(-1) ?? ''))
    return 'trailing-text';
  if (
    kind === 'attribute' &&
    (/[?$]$/.test(name) ||
      (shape === 'static' &&
        /\{\{[^}]+\}\}|\[\[[^\]]+\]\]/.test(strings?.[0] ?? '')))
  )
    return 'legacy';
  if (kind !== 'attribute' && shape === 'mixed') return 'mixed';
  return 'valid';
}

export function partFor(
  document: LitTemplateDocument,
  binding: LitBindingRecord
): Part | undefined {
  const {kind, name = '', elementTagName: tag = ''} = binding;
  if (binding.shape === 'unknown' || (kind === 'child' && tag === 'style'))
    return;
  const unnamed = kind === 'element' || kind === 'child';
  const range = unnamed ? binding.expressionRanges[0] : binding.nameRange;
  if (!range || (!unnamed && !name)) return;
  return {document, binding, range, name, tag, syntax: syntaxOf(binding)};
}

const attributePriority: readonly Problem[] = [
  'nullable',
  'boolean',
  'complex',
  'type',
];

export type ValueFacts =
  | {kind: 'directive'; outcome: 'invalid' | 'bad-payload'}
  | {kind: 'element'; sources: readonly Type[]}
  | {kind: 'listener'; nonCallable: Type | undefined}
  | {kind: 'property'; target: Type; incompatible: Type | undefined}
  | {
      kind: 'toggle';
      target: Type | undefined;
      acceptsBoolean: boolean;
      incompatible: Type | undefined;
    }
  | {
      kind: 'attribute';
      problems: ReadonlySet<Problem>;
      primary: Problem | undefined;
    };

// Coverage belongs to the analysis even if the corresponding rule is off.
export async function inspectValue(
  {targets, checks, incomplete: issue}: SemanticContext,
  {binding, tag, name, range}: Part
): Promise<ValueFacts | undefined> {
  const {kind} = binding;
  const incomplete = (code = 'binding-type-unavailable') =>
    issue(
      code,
      `Cannot establish ${kind} semantics for '${name || tag}'.`,
      range
    );

  const segments = await settleAll(
    binding.expressionRanges.map((_, index) => outcomes(checks, binding, index))
  );

  const values = segments.flat();
  if (values.includes('invalid'))
    return {kind: 'directive', outcome: 'invalid'};
  if (values.includes('bad-payload'))
    return {kind: 'directive', outcome: 'bad-payload'};
  if (values.includes('opaque')) incomplete('unsupported-lit-binding-value');
  if (values.includes('incomplete')) incomplete();
  if (
    kind === 'attribute' &&
    segments.some((segment) => segment.length === 1 && segment[0] === 'nothing')
  )
    return;
  const sources = values.filter(
    (value): value is Type => typeof value !== 'string'
  );

  if (kind === 'element') return {kind, sources};
  if (kind === 'child') {
    for (const source of sources) {
      if (source.flags & (TypeFlags.Never | TypeFlags.Any)) continue;
      if (!(await renderable(targets, source, new Set()))) {
        incomplete();
        break;
      }
    }
    return;
  }

  if (kind === 'event-listener') {
    for (const source of sources) {
      const result = await eventListenerCompatibility(checks.checker, source);
      if (result === 'incomplete') incomplete();
      if (result === 'incompatible')
        return {kind: 'listener', nonCallable: source};
    }

    return {kind: 'listener', nonCallable: undefined};
  }

  if (kind === 'property') {
    if (values.includes('nothing'))
      sources.push(await checks.checker.getUndefinedType());
    if (!sources.length) return;
    const target = await targets.property(tag, name);
    if (typeof target === 'string') {
      incomplete(target);
      return;
    }

    for (const source of sources) {
      if (!(await checks.checker.isTypeAssignableTo(source, target)))
        return {kind, target, incompatible: source};
    }

    return {kind, target, incompatible: undefined};
  }

  if (segments.length && !sources.length && binding.shape === 'expression-only')
    return;
  const attribute = await targets.attribute(tag, name);
  if (attribute.kind !== 'known') {
    if (segments.length) incomplete('unknown-template-member');
    return;
  }

  if (kind === 'boolean-attribute') {
    const {type: target, conversion} = attribute;
    if (!conversion || (attribute.config && !target)) {
      incomplete();
      return;
    }
    const valid = target
      ? await acceptsBoolean(target)
      : conversion === 'Boolean';
    if (valid) {
      for (const source of sources) {
        const result = await classifyBooleanSource(source);
        if (result === 'incomplete') incomplete();
        if (result === 'incompatible-source')
          return {
            kind: 'toggle',
            target,
            acceptsBoolean: valid,
            incompatible: source,
          };
      }
    }
    return {
      kind: 'toggle',
      target,
      acceptsBoolean: valid,
      incompatible: undefined,
    };
  }

  const problems = await attributeProblems(
    attribute,
    binding,
    segments,
    checks.checker
  );

  if (problems.has('incomplete'))
    incomplete('attribute-conversion-unavailable');
  // Determine precedence independently of which diagnostics are enabled.
  const primary = attributePriority.find((problem) => problems.has(problem));
  return {kind: 'attribute', problems, primary};
}

async function renderable(
  targets: Targets,
  type: Type,
  seen: Set<number>
): Promise<boolean> {
  if (type.isErrorType() || type.flags & TypeFlags.Unknown || seen.has(type.id))
    return false;
  if (type.isUnionType()) {
    for (const part of await type.getTypes())
      if (!(await renderable(targets, part, seen))) return false;
    return true;
  }

  if (!(type.flags & TypeFlags.Object)) return true;
  const symbol = (await type.getAliasSymbol()) ?? (await type.getSymbol());
  if (symbol?.name.includes('TemplateResult')) {
    const declaration = await symbol.declarations[0]?.resolve();
    if (
      declaration
        ?.getSourceFile()
        .fileName.replaceAll('\\', '/')
        .includes('/node_modules/lit-html/')
    )
      return true;
  }

  const {checker} = targets.context.checks;
  const path = new Set(seen).add(type.id);
  if (type.isTupleType() || (await checker.isArrayType(type))) {
    const item = await type.getNumberIndexType();
    return !!item && renderable(targets, item, path);
  }

  const node = await targets.global('Node');
  if (node && (await checker.isTypeAssignableTo(type, node))) return true;

  const yields = await targets.iterationValues(type);
  if (!yields) return false;
  for (const value of yields) {
    if (!(await renderable(targets, value, path))) return false;
  }

  return true;
}
