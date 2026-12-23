import type {Conversion} from './conversion.js';
import type {EventListenerCompatibility} from '../compatibility.js';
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
import {attributeFacts, type AttributeFacts} from './attributes.js';
import {settleAll} from '../binding-context.js';

export interface Part {
  document: LitTemplateDocument;
  binding: LitBindingRecord;
  name: string;
  tag: string;
  range: SourceRange;
}

export function partFor(
  document: LitTemplateDocument,
  binding: LitBindingRecord
): Part | undefined {
  const {kind, name = '', elementTagName: tag = ''} = binding;
  if (binding.shape === 'unknown' || (kind === 'child' && tag === 'style')) {
    return;
  }

  const unnamed = kind === 'element' || kind === 'child';
  const range = unnamed ? binding.expressionRanges[0] : binding.nameRange;
  if (!range || (!unnamed && !name)) {
    return;
  }

  return {document, binding, range, name, tag};
}

export type ValueFacts =
  | {kind: 'directive'; payloads: readonly Type[]}
  | {kind: 'element'; sources: readonly Type[]}
  | {
      kind: 'listener';
      listeners: readonly {
        source: Type;
        compatibility: EventListenerCompatibility;
      }[];
    }
  | {kind: 'property'; target: Type; sources: readonly Type[]}
  | {
      kind: 'toggle';
      target: Type | undefined;
      conversion: Conversion;
      inputs: readonly {
        source: Type;
        compatibility: Awaited<ReturnType<typeof classifyBooleanSource>>;
      }[];
      acceptsBoolean: boolean | undefined;
    }
  | AttributeFacts;

export async function inspectValue(
  {targets: root, checks, incomplete: issue}: SemanticContext,
  part: Part,
  checkDirective: (part: Part, name: string, arity: number) => boolean
): Promise<ValueFacts | undefined> {
  const {binding, tag, name, range} = part;
  const {kind} = binding;
  const targets = root.forNamespace(binding.namespace);
  const incomplete = (code = 'binding-type-unavailable') =>
    issue(
      code,
      `Cannot establish ${kind} semantics for '${name || tag}'.`,
      range
    );

  const segments = await settleAll(
    binding.expressionRanges.map((_, index) =>
      outcomes(checks, binding, index, (name, arity) =>
        checkDirective(part, name, arity)
      )
    )
  );

  const values = segments.flat();
  if (values.includes('blocked')) {
    return;
  }

  if (values.includes('opaque')) {
    incomplete('unsupported-lit-binding-value');
  }

  if (values.includes('incomplete')) {
    incomplete();
  }

  if (
    kind === 'attribute' &&
    segments.some((segment) => segment.length === 1 && segment[0] === 'nothing')
  ) {
    return;
  }

  if (kind === 'child') {
    const payloads = values.flatMap((item) =>
      typeof item === 'object' && 'payload' in item ? [item.payload] : []
    );

    if (payloads.length) {
      return {kind: 'directive', payloads};
    }
  }

  const sources = values.filter(
    (value): value is Type => typeof value !== 'string' && !('payload' in value)
  );

  if (kind === 'element') {
    return {kind, sources};
  }

  if (kind === 'child') {
    for (const source of sources) {
      if (source.flags & (TypeFlags.Never | TypeFlags.Any)) {
        continue;
      }

      if (!(await renderable(targets, source, new Set()))) {
        incomplete();
        break;
      }
    }
    return;
  }

  if (kind === 'event-listener') {
    const listeners = [];
    for (const source of sources) {
      const compatibility = await eventListenerCompatibility(
        checks.checker,
        source
      );
      listeners.push({source, compatibility});
      if (compatibility === 'incomplete') {
        incomplete();
      } else if (compatibility === 'incompatible') {
        break;
      }
    }

    return {kind: 'listener', listeners};
  }

  if (kind === 'property') {
    if (values.includes('nothing')) {
      sources.push(await checks.checker.getUndefinedType());
    }

    if (!sources.length) {
      return;
    }

    const target = await targets.property(tag, name);
    if (typeof target === 'string') {
      incomplete(target);
      return;
    }

    return {kind, target, sources};
  }

  if (
    segments.length &&
    !sources.length &&
    binding.shape === 'expression-only'
  ) {
    return;
  }

  const attribute = await targets.attribute(tag, name);
  if (attribute.kind !== 'known') {
    if (
      segments.length ||
      (attribute.kind === 'unavailable' && targets.component(tag))
    ) {
      incomplete('unknown-template-member');
    }

    return;
  }

  if (kind === 'boolean-attribute') {
    const {type: target, conversion} = attribute;
    if (!conversion || (attribute.config && !target)) {
      incomplete();
      return;
    }
    const accepts = target ? await acceptsBoolean(target) : undefined;
    const inputs = [];
    if (accepts ?? conversion === 'Boolean') {
      for (const source of sources) {
        const compatibility = await classifyBooleanSource(source);
        inputs.push({source, compatibility});
        if (compatibility === 'incomplete') {
          incomplete();
        } else if (compatibility === 'incompatible-source') {
          break;
        }
      }
    }

    return {
      kind: 'toggle',
      target,
      conversion,
      inputs,
      acceptsBoolean: accepts,
    };
  }

  return attributeFacts(attribute, binding, segments, checks.checker, () =>
    incomplete('attribute-conversion-unavailable')
  );
}

async function renderable(
  targets: Targets,
  type: Type,
  seen: Set<number>
): Promise<boolean> {
  if (
    type.isErrorType() ||
    type.flags & TypeFlags.Unknown ||
    seen.has(type.id)
  ) {
    return false;
  }

  if (type.isUnionType()) {
    for (const part of await type.getTypes()) {
      if (!(await renderable(targets, part, seen))) {
        return false;
      }
    }

    return true;
  }

  if (!(type.flags & TypeFlags.Object)) {
    return true;
  }

  const symbol = (await type.getAliasSymbol()) ?? (await type.getSymbol());
  if (symbol?.name.includes('TemplateResult')) {
    const declaration = await symbol.declarations[0]?.resolve();
    if (
      declaration
        ?.getSourceFile()
        .fileName.replaceAll('\\', '/')
        .includes('/node_modules/lit-html/')
    ) {
      return true;
    }
  }

  const {checker} = targets.context.checks;
  const path = new Set(seen).add(type.id);
  if (type.isTupleType() || (await checker.isArrayType(type))) {
    const item = await type.getNumberIndexType();
    return !!item && renderable(targets, item, path);
  }

  const node = await targets.global('Node');
  if (node && (await checker.isTypeAssignableTo(type, node))) {
    return true;
  }

  const yields = await targets.iterationValues(type);
  if (!yields) {
    return false;
  }

  for (const value of yields) {
    if (!(await renderable(targets, value, path))) {
      return false;
    }
  }

  return true;
}
