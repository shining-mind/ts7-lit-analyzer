import {TypeFlags, type Type} from 'typescript/async';
import {
  acceptsBoolean,
  classifyBooleanSource,
  eventListenerCompatibility,
} from '../lit-binding.js';
import type {LitBindingRecord, LitTemplateDocument} from '../lit-document.js';
import {candidate, type BuiltinRuleId} from './builtins.js';
import type {Targets, AttributeTarget} from './targets.js';
import type {SourceRange} from '../../contracts.js';
import {outcomes} from './values.js';
import {attributeProblems} from './attributes.js';
import {settleAll} from '../binding-context.js';

interface Part {
  targets: Targets;
  document: LitTemplateDocument;
  range: SourceRange;
  name: string;
  tag: string;
  sources: Type[];
  incomplete: (code?: string) => void;
}

export async function checkBinding(
  targets: Targets,
  document: LitTemplateDocument,
  binding: LitBindingRecord
) {
  const context = targets.context;
  const {checks} = context;
  const {kind, name = '', elementTagName: tag = ''} = binding;
  const range =
    kind === 'element' || kind === 'child'
      ? binding.expressionRanges[0]
      : binding.nameRange;
  if (!range) return;
  const report = (id: BuiltinRuleId, message: string) =>
    candidate(context, id, {document, range, message});
  const incomplete = (code = 'binding-type-unavailable') =>
    context.incomplete(
      code,
      `Cannot establish ${kind} semantics for '${name || tag}'.`,
      range
    );

  // Name errors survive even when the directive prevents a write.
  if (kind === 'property' && context.enabled('no-unknown-property')) {
    if ((await targets.property(tag, name)) === 'unknown-template-member')
      report('no-unknown-property', `Unknown property '${name}' on <${tag}>.`);
  }

  if (
    (kind === 'attribute' || kind === 'boolean-attribute') &&
    context.enabled('no-unknown-attribute') &&
    (await targets.attribute(tag, name)).kind === 'missing'
  )
    report('no-unknown-attribute', `Unknown attribute '${name}' on <${tag}>.`);

  const segments = await settleAll(
    binding.expressionRanges.map((_, index) => outcomes(checks, binding, index))
  );

  const values = segments.flat();
  if (values.includes('invalid'))
    return report(
      'no-invalid-directive-binding',
      'Invalid directive placement or argument count.'
    );

  if (values.includes('bad-payload'))
    return report(
      'no-incompatible-type-binding',
      'The directive requires text, a removal value or a skipped write.'
    );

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

  const removing = values.includes('nothing');
  if (kind === 'child' || kind === 'element') {
    for (const source of sources) {
      if (source.flags & (TypeFlags.Never | TypeFlags.Any)) continue;
      if (kind === 'element')
        return report(
          'no-incompatible-type-binding',
          'An element binding requires a directive.'
        );

      if (!(await renderable(targets, source, new Set()))) return incomplete();
    }

    return;
  }

  const part = {
    targets,
    document,
    range,
    tag,
    name,
    sources,
    incomplete,
  };

  if (kind === 'event-listener') return checkListener(part);
  if (kind === 'property') return checkProperty(part, removing);
  const attribute = await targets.attribute(tag, name);
  if (segments.length && !sources.length && binding.shape === 'expression-only')
    return;
  if (attribute.kind !== 'known') {
    if (segments.length) incomplete('unknown-template-member');
    return;
  }

  if (kind === 'boolean-attribute') return checkToggle(part, attribute);
  const problems = await attributeProblems(
    attribute,
    binding,
    segments,
    checks.checker
  );

  if (problems.has('incomplete'))
    incomplete('attribute-conversion-unavailable');
  if (problems.has('nullable'))
    report(
      'no-nullable-attribute-binding',
      'Null and undefined commit empty text. Use nothing to remove the attribute.'
    );
  else if (problems.has('boolean'))
    report(
      'no-boolean-in-attribute-binding',
      `Check boolean presence with ?${name} or serialize the value explicitly.`
    );
  else if (problems.has('complex'))
    report(
      'no-complex-attribute-binding',
      `Use a property binding for complex values of '${name}'.`
    );
  else if (problems.has('type'))
    report(
      'no-incompatible-type-binding',
      `Incompatible attribute value for '${name}'.`
    );
}

async function checkListener({
  targets,
  document,
  range,
  sources,
  incomplete,
}: Part) {
  const {context} = targets;
  const {checks} = context;

  for (const source of sources) {
    const result = await eventListenerCompatibility(checks.checker, source);
    if (result === 'incomplete') incomplete();
    if (result === 'incompatible') {
      const sourceTypeText = await checks.checker.typeToString(source);
      candidate(context, 'no-noncallable-event-binding', {
        document,
        range,
        message: `Event listener type '${sourceTypeText}' is not callable and has no callable handleEvent.`,
        sourceTypeText,
      });

      return;
    }
  }
}

async function checkProperty(
  {targets, document, range, name, tag, sources, incomplete}: Part,
  removing: boolean
) {
  const {context} = targets;
  const {checks} = context;
  if (removing) sources.push(await checks.checker.getUndefinedType());
  if (!sources.length) return;
  const target = await targets.property(tag, name);
  if (typeof target === 'string') return incomplete(target);

  for (const source of sources) {
    if (!(await checks.checker.isTypeAssignableTo(source, target))) {
      const [sourceTypeText, targetTypeText] = await checks.describe(
        source,
        target
      );

      candidate(context, 'no-incompatible-type-binding', {
        document,
        range,
        message: `Type '${sourceTypeText}' is not assignable to '${targetTypeText}'.`,
        sourceTypeText,
        targetTypeText,
      });

      return;
    }
  }
}

async function checkToggle(
  {targets, document, range, name, sources, incomplete}: Part,
  attribute: AttributeTarget
) {
  const {context} = targets;
  const {checks} = context;
  if (!attribute.conversion || (attribute.config && !attribute.type))
    return incomplete();
  const valid = attribute.type
    ? await acceptsBoolean(attribute.type)
    : attribute.conversion === 'Boolean';
  if (!valid) {
    const targetTypeText = attribute.type
      ? await checks.checker.typeToString(attribute.type)
      : 'string';
    return candidate(context, 'no-invalid-boolean-binding', {
      document,
      range,
      targetTypeText,
      message: `Boolean binding '${name}' targets a non-boolean attribute.`,
    });
  }

  for (const source of sources) {
    const result = await classifyBooleanSource(source);
    if (result === 'incomplete') incomplete();
    if (result === 'incompatible-source') {
      const [sourceTypeText, targetTypeText] = await checks.describe(
        source,
        attribute.type ?? (await checks.checker.getBooleanType())
      );

      candidate(context, 'no-incompatible-type-binding', {
        document,
        range,
        message: `Type '${sourceTypeText}' is not assignable to 'boolean | null | undefined'.`,
        sourceTypeText,
        targetTypeText,
      });

      return;
    }
  }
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
