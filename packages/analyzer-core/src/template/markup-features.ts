import {svgAttributes} from './semantics/svg-data.js';
import {bindingOrder} from './binding-order.js';
import {SymbolFlags, TypeFlags, type Type} from 'typescript/async';
import type {WebComponentRecord} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import type {
  DocumentedName,
  ManifestClassDocumentation,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {SourceRange} from '../contracts.js';
import {componentEntry, findMember} from '../registry.js';
import {settleAll} from './binding-context.js';
import {valueInserter} from './edit-projection.js';
import type {MarkupLocation, MarkupPosition} from './markup-position.js';
import type {SemanticInput} from './semantics/context.js';
import {builtInHtmlVocabulary} from './semantics/html-data.js';
import {Targets, type AttributeTarget} from './semantics/targets.js';
import {acceptsBoolean} from './lit-binding.js';

export interface MarkupCompletion {
  kind:
    | 'tag'
    | 'property'
    | 'attribute'
    | 'toggle'
    | 'event'
    | 'literal'
    | 'slot'
    | 'css';
  label: string;
  insertText: string;
  sortText?: string;
  range: SourceRange;
  documentation?: string;
  documentationMarkdown?: string;
  typeText?: string;
  /** Component events alone carry a receiver. Documentation is display-only. */
  componentEvent?: {tagName: string; documentedType?: string};
}

export interface MarkupHover {
  range: SourceRange;
  signature: string;
  language?: 'css';
  documentationMarkdown?: string;
  typeText?: string;
  detail?: string;
  documentation?: string;
}

function manifestNames(
  position: MarkupLocation,
  documentation: readonly ManifestClassDocumentation[]
):
  | {
      kind: 'tag' | 'property' | 'event' | 'attribute';
      names: readonly DocumentedName[];
    }
  | undefined {
  if (position.kind === 'value') return;
  if (position.kind === 'tag') {
    const tags = new Set(documentation.flatMap((item) => item.tags));
    const names: DocumentedName[] = [];
    for (const tag of tags) {
      const entry = componentEntry(undefined, documentation, tag);
      if (entry?.source === 'manifest')
        names.push({
          name: tag,
          ...(entry.documentation.description && {
            description: entry.documentation.description,
          }),
        });
    }
    return {kind: 'tag', names};
  }
  const entry = componentEntry(undefined, documentation, position.tagName);
  if (entry?.source !== 'manifest') return;
  if (position.modifier === '.')
    return {kind: 'property', names: entry.documentation.properties};
  if (position.modifier === '@')
    return {kind: 'event', names: entry.documentation.events};
  if (!position.modifier)
    return {kind: 'attribute', names: entry.documentation.attributes};
  return undefined;
}

export function completeManifestMarkup(
  position: MarkupLocation,
  offset: number,
  documentation: readonly ManifestClassDocumentation[]
): MarkupCompletion[] {
  const choices = manifestNames(position, documentation);
  if (!choices) return [];
  const {kind, names} = choices;
  const assigned = new Set(position.assigned.map(bindingKey));
  const normalize = (name: string) =>
    kind === 'attribute' || kind === 'tag' ? name.toLowerCase() : name;
  const prefix = normalize(
    position.name.slice(0, offset - position.range.start)
  );
  return names
    .filter(
      ({name}) =>
        isMarkupCompletionName(name) &&
        normalize(name).startsWith(prefix) &&
        !assigned.has(bindingKey(position.modifier + name))
    )
    .map(({name, description}) => ({
      kind,
      label: name,
      insertText: name,
      range: position.range,
      ...(description && {documentation: description}),
      ...(kind === 'event' && {componentEvent: {tagName: position.tagName}}),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function manifestMarkupHover(
  position: MarkupLocation,
  documentation: readonly ManifestClassDocumentation[]
): MarkupHover | undefined {
  const choices = manifestNames(position, documentation);
  const item = choices?.names.find(
    ({name}) =>
      bindingKey(position.modifier + name) ===
      bindingKey(position.modifier + position.name)
  );
  if (!item || !choices) return;
  return {
    range: position.range,
    signature: `(${choices.kind}) ${position.modifier}${item.name}`,
    ...(item.description && {documentation: item.description}),
  };
}

async function literalValues(target: AttributeTarget) {
  const values = new Set<string>();
  const {type, conversion} = target;
  if (!type || !conversion || type.isErrorType()) {
    return values;
  }
  const members = type.isUnionType() ? await type.getTypes() : [type];
  for (const item of members) {
    if (conversion === 'String' && item.isStringLiteralType()) {
      values.add(item.value);
    } else if (
      conversion === 'Number' &&
      item.isNumberLiteralType() &&
      Number.isFinite(item.value) &&
      Object.is(Number(String(item.value)), item.value)
    ) {
      values.add(String(item.value));
    } else if (
      conversion === 'Boolean' &&
      (item.isBooleanLiteralType()
        ? item.value
        : !!(item.flags & TypeFlags.Boolean))
    ) {
      values.add('true');
    }
  }
  return values;
}

async function platform(tag: string) {
  const html = await builtInHtmlVocabulary();
  const native = html.tag(tag);
  const attributes = new Map(
    html.attributes(tag).map((item) => [item.name, item])
  );
  return {native, attributes};
}

function bindingKey(raw: string) {
  return /^[.@]/.test(raw) ? raw : raw.replace(/^\?/, '').toLowerCase();
}

/** Check a bare name, a single initial character, or a run of continuation
 * characters. The binding modifier is outside the completion range. */
export function isMarkupCompletionName(
  text: string,
  part: 'initial' | 'continuation' | 'name' = 'name'
): boolean {
  if (part === 'initial') return /^[\p{L}_$]$/u.test(text);
  if (part === 'continuation') return /^[\p{L}\d_:.$-]+$/u.test(text);
  return /^[\p{L}_$][\p{L}\d_:.$-]*$/u.test(text);
}

export async function completeMarkup(
  position: MarkupPosition,
  input: SemanticInput
) {
  const {tagName: tag, modifier, range} = position;
  const targets = new Targets(input, position.namespace === 'svg');
  const items = new Map<string, MarkupCompletion>();
  function add(
    kind: MarkupCompletion['kind'],
    label: string,
    documentation?: string,
    typeText?: string,
    insertText = label,
    componentEvent?: MarkupCompletion['componentEvent']
  ) {
    if (
      kind !== 'literal' &&
      kind !== 'slot' &&
      !isMarkupCompletionName(label)
    ) {
      return;
    }
    items.set(label, {
      kind,
      label,
      range,
      insertText,
      ...(documentation ? {documentation} : {}),
      ...(typeText ? {typeText} : {}),
      ...(componentEvent && {componentEvent}),
    });
  }

  if (position.kind === 'tag') {
    await tagNames(targets, add);
  } else if (tag && !targets.conflict(tag)) {
    if (position.kind === 'value') {
      await valueChoices(position, targets, add);
    } else {
      const existing = new Set(position.assigned.map(bindingKey));
      const available = (name: string) =>
        !existing.has(bindingKey(modifier + name));
      if (modifier === '.') {
        await propertyNames(tag, targets, available, add);
      } else {
        await attributeNames(position, targets, available, add);
      }
    }
  }
  if (
    !targets.svg &&
    input.manifestDocumentation &&
    position.kind === 'binding' &&
    !targets.conflict(tag)
  ) {
    const entry = componentEntry(input.view, input.manifestDocumentation, tag);
    if (entry?.source === 'mixed') {
      const {documentation} = entry;
      const names =
        modifier === '.'
          ? documentation.properties
          : modifier === '@'
            ? documentation.events
            : documentation.attributes;
      const existing = new Set(position.assigned.map(bindingKey));
      for (const {name, description} of names) {
        const answer = items.get(name);
        if (answer && !answer.documentation && description) {
          items.set(name, {...answer, documentation: description});
        } else if (
          !answer &&
          modifier === '@' &&
          !existing.has(bindingKey('@' + name))
        ) {
          add('event', name, description, undefined, name, {tagName: tag});
        }
      }
    }
  }
  const component = position.kind === 'binding' && targets.component(tag);
  const compare = component
    ? bindingOrder(component, modifier)
    : (a: string, b: string) => a.localeCompare(b);
  return [...items.values()].sort((a, b) => compare(a.label, b.label));
}

type AddChoice = (
  kind: MarkupCompletion['kind'],
  label: string,
  documentation?: string,
  typeText?: string,
  insertText?: string,
  componentEvent?: MarkupCompletion['componentEvent']
) => void;

async function tagNames(targets: Targets, add: AddChoice) {
  const input = targets.context;
  if (targets.svg) {
    const map = await targets.elementMap();
    for (const symbol of (await map?.getProperties()) ?? []) {
      add('tag', symbol.name);
    }

    return;
  }

  // Like native HTML names, the SVG entry point is available while typing
  // without a checker round trip. Only its children need the SVG name map.
  add('tag', 'svg');

  const html = await builtInHtmlVocabulary();
  const nativeTags = new Set(html.tags().map(({name}) => name));
  for (const {name, description} of html.tags()) {
    add('tag', name, description);
  }
  for (const {name} of targets.context.htmlData?.tags() ?? []) {
    if (!nativeTags.has(name)) add('tag', name);
  }
  for (const component of input.view.components()) {
    for (const registration of component.registrations) {
      if (!targets.conflict(registration.tagName)) {
        const entry =
          !component.declaration.description &&
          input.manifestDocumentation &&
          componentEntry(
            input.view,
            input.manifestDocumentation,
            registration.tagName
          );
        add(
          'tag',
          registration.tagName,
          component.declaration.description ||
            (entry && entry.source === 'mixed'
              ? entry.documentation.description
              : undefined)
        );
      }
    }
  }
}

async function valueChoices(
  position: MarkupPosition,
  targets: Targets,
  add: AddChoice
) {
  const {tagName: tag, name} = position;
  const input = targets.context;

  const slot = name === 'slot';
  let values: readonly string[];
  if (slot) {
    if (!position.parent) return;
    const slots =
      new Targets(input).component(position.parent)?.declaration.slots ?? [];
    values = slots.map((item) => item.name).filter(Boolean);
  } else {
    if (targets.svg) {
      return;
    }

    const target = await targets.attribute(tag, name);
    const native = (await builtInHtmlVocabulary()).attribute(tag, name);
    values = target.resolution
      ? [...(await literalValues(target))]
      : target.keywords
        ? [...target.keywords]
        : [...(native?.choices ?? target.choices ?? [])];
  }
  if (!values.length) return;
  const source = await input.checks.source();
  const insert =
    source &&
    (await valueInserter(position, source.text, async (bare) => {
      const key = bare.toLowerCase();
      if (
        !isMarkupCompletionName(bare) ||
        values.some((value) => value.toLowerCase() === key)
      )
        return false;
      return (
        !!targets.attributeResolution(tag, key) ||
        (await platform(tag)).attributes.has(key)
      );
    }));
  if (!insert) return;
  for (const value of values) {
    const newText = insert(value);
    if (newText !== undefined)
      add(slot ? 'slot' : 'literal', value, undefined, undefined, newText);
  }
}

async function propertyNames(
  tag: string,
  targets: Targets,
  available: (name: string) => boolean,
  add: AddChoice
) {
  const component = targets.component(tag);
  const input = targets.context;

  if (component) {
    const members = component.declaration.members ?? [];
    await settleAll(
      members.map(async (member) => {
        if (
          member.kind === 'field' &&
          !member.readonly &&
          available(member.name)
        ) {
          const type = await input.registry.memberType(
            component.declarationEvidence.id,
            member.name,
            input.options
          );
          add('property', member.name, member.description, type?.text);
        }
      })
    );
  } else if (targets.svg || (await platform(tag)).native) {
    const instance = await targets.instance(tag);
    const fields = (await instance?.getProperties()) ?? [];
    await settleAll(
      fields.map(async (symbol) => {
        if (
          symbol.flags & (SymbolFlags.Property | SymbolFlags.SetAccessor) &&
          available(symbol.name) &&
          !(await input.checks.checker.isReadonlySymbol(symbol))
        ) {
          add('property', symbol.name);
        }
      })
    );
  }
}

async function eventTypeText(
  component: WebComponentRecord,
  name: string,
  targets: Targets
) {
  const dispatches = component.eventDispatches?.filter(
    (dispatch) => dispatch.name === name
  );
  if (!dispatches?.length) {
    return undefined;
  }

  const event = await targets.global('Event');
  if (!event || event.isErrorType()) {
    return undefined;
  }

  const {checks} = targets.context;
  let payload: Type | undefined;
  for (const dispatch of dispatches) {
    const type = await checks.dispatchType(dispatch.fileName, dispatch.range);
    if (
      !type ||
      type.isErrorType() ||
      type.flags & (TypeFlags.Any | TypeFlags.Never | TypeFlags.Unknown) ||
      (payload && payload.id !== type.id) ||
      !(await checks.checker.isTypeAssignableTo(type, event))
    ) {
      return undefined;
    }

    payload = type;
  }

  return payload && checks.checker.typeToString(payload);
}

function documentedEventTypes(component: WebComponentRecord) {
  const events = new Map<string, {depth: number; type: string | undefined}>();
  for (const entry of component.documentationEvidence ?? []) {
    if (!entry.name || (entry.tagName !== 'fires' && entry.tagName !== 'event'))
      continue;
    const depth = entry.inheritanceDepth ?? 0;
    const current = events.get(entry.name);
    if (!current || depth < current.depth) {
      events.set(entry.name, {depth, type: entry.documentedEventType});
    } else if (
      current.depth === depth &&
      current.type !== entry.documentedEventType
    ) {
      current.type = undefined;
    }
  }
  return events;
}

async function attributeNames(
  position: MarkupPosition,
  targets: Targets,
  available: (name: string) => boolean,
  add: AddChoice
) {
  const {tagName: tag, modifier} = position;
  const component = targets.component(tag);
  if (targets.svg) {
    if (!(await targets.instance(tag))) {
      return;
    }

    if (modifier === '@') {
      const events = await targets.eventMap();
      for (const {name} of (await events?.getProperties()) ?? []) {
        if (available(name)) {
          add('event', name);
        }
      }
    } else if (!modifier) {
      for (const name of svgAttributes(tag)) {
        if (available(name)) {
          add('attribute', name);
        }
      }
    }

    return;
  }

  const declaration = component?.declaration;
  const {attributes} = await platform(tag);
  if (modifier === '@') {
    const nativeEvents = new Set<string>();
    for (const {name, description} of attributes.values()) {
      if (name.startsWith('on') && available(name.slice(2))) {
        const eventName = name.slice(2);
        nativeEvents.add(eventName);
        add('event', eventName, description);
      }
    }
    for (const name of targets.context.htmlData?.events(tag) ?? []) {
      if (available(name) && !nativeEvents.has(name)) add('event', name);
    }
    if (component) {
      const events = component.declaration.events ?? [];
      const names = new Set([
        ...events.map((event) => event.name),
        ...(component.eventDispatches?.map((dispatch) => dispatch.name) ?? []),
      ]);
      const documented = documentedEventTypes(component);
      await settleAll(
        [...names].map(async (name) => {
          const target = await targets.event(tag, name);
          if (available(name) && target.kind === 'known') {
            const type = await eventTypeText(component, name, targets);
            const documentedType = !type && documented.get(name)?.type;
            add('event', name, target.event?.description, type, name, {
              tagName: tag,
              ...(documentedType && {documentedType}),
            });
          }
        })
      );
    }
  } else {
    const toggle = modifier === '?';
    for (const {name, description, boolean} of attributes.values()) {
      if (
        available(name) &&
        (!toggle || boolean) &&
        !name.startsWith('on') &&
        (!component || !targets.attributeResolution(tag, name))
      ) {
        add(toggle ? 'toggle' : 'attribute', name, description);
      }
    }
    for (const attr of targets.context.htmlData?.attributes(tag) ?? []) {
      if (
        !available(attr.name) ||
        (toggle && attr.conversion !== 'Boolean') ||
        attr.name.startsWith('on') ||
        attributes.has(attr.name)
      ) {
        continue;
      }
      const target = await targets.attribute(tag, attr.name);
      if (target.kind === 'known' && !target.resolution) {
        add(toggle ? 'toggle' : 'attribute', attr.name);
      }
    }
    for (const attr of declaration?.attributes ?? []) {
      if (!available(attr.name)) {
        continue;
      }
      if (toggle) {
        const target = await targets.attribute(tag, attr.name);
        if (
          target.conversion !== 'Boolean' ||
          !target.type ||
          !(await acceptsBoolean(target.type))
        ) {
          continue;
        }
      }
      add(toggle ? 'toggle' : 'attribute', attr.name, attr.description);
    }
  }
}

async function aliasDisplay(type: Type, input: SemanticInput) {
  const {checker} = input.checks;
  // An optional member can expose an anonymous union of all alternatives
  // and undefined. Only expand a named alias the checker can recover.
  const value =
    type.isUnionType() && !(await type.getAliasSymbol())
      ? await checker.getNonNullableType(type)
      : type;
  const array = value.isTypeReference() && (await checker.isArrayType(value));
  const element = array ? (await checker.getTypeArguments(value))[0] : value;
  if (!element?.isUnionType()) return;
  const alias = await element.getAliasSymbol();
  if (!alias) return;
  const members = await element.getTypes();
  if (
    members.length > 24 ||
    !members.every((member) => member.isStringLiteralType())
  )
    return;
  const literals = [
    ...new Set(members.map((member) => JSON.stringify(member.value))),
  ];
  const prefix = 'type ' + alias.name + ' = ';
  if (prefix.length + literals.join(' | ').length > 256) return;
  const lines: string[] = [];
  let line = prefix + literals[0];
  for (const literal of literals.slice(1)) {
    if (line.length + literal.length + 3 <= 72) line += ' | ' + literal;
    else {
      lines.push(line);
      line = '  | ' + literal;
    }
  }
  lines.push(line);
  return {
    detail: lines.join('\n'),
    ...(value.id === type.id && {display: alias.name + (array ? '[]' : '')}),
  };
}

export async function markupHover(
  position: MarkupPosition,
  input: SemanticInput
): Promise<MarkupHover | undefined> {
  const {tagName: tag, modifier, name, range} = position;
  const targets = new Targets(input, position.namespace === 'svg');
  if (targets.conflict(tag)) {
    return;
  }
  const component = targets.component(tag);
  const {checker} = input.checks;
  let documentation: string | undefined;
  let typeText: string | undefined;
  let detail: string | undefined;
  let kind = 'attribute';
  let knownTarget = false;
  if (targets.svg && position.kind === 'tag') {
    const instance = await targets.instance(tag);
    if (!instance || instance.isErrorType()) {
      return;
    }

    kind = 'tag';
    typeText = await checker.typeToString(instance);
  } else if (position.kind === 'tag') {
    const native = (await platform(tag)).native;
    if (!component && !native) {
      return;
    }
    knownTarget = true;
    kind = 'tag';
    documentation = component?.declaration.description ?? native?.description;
    typeText = component?.declaration.name;
  } else if (modifier === '@') {
    kind = 'event';
    const target = await targets.event(tag, name, true);
    if (target.kind === 'known') {
      knownTarget = true;
      documentation = target.documentation;
      if (target.component) {
        typeText = await eventTypeText(target.component, name, targets);
      } else if (target.type) {
        typeText = await checker.typeToString(target.type);
      }
    }
  } else {
    const attributeTarget =
      component && modifier !== '.'
        ? await targets.attribute(tag, name)
        : undefined;
    const attribute = attributeTarget?.resolution?.attribute;
    const field = modifier === '.' ? name : attributeTarget?.fieldName;
    if (modifier === '.') {
      kind = 'property';
    }
    const member =
      component && field ? findMember(component, field) : undefined;
    if (component && field && member) {
      knownTarget = !!attribute;
      documentation = attribute?.description ?? member.description;
      if (member.kind === 'method') {
        kind = 'method';
      }
      const read = await input.registry.memberType(
        component.declarationEvidence.id,
        field,
        input.options
      );
      if (read) {
        const type = await input.checks.member(read.reference);
        const alias = await aliasDisplay(type, input);
        detail = alias?.detail;
        typeText = alias?.display ?? read.text;
        if (
          attribute &&
          component.bindingEvidence?.some(
            (e) => e.status === 'confirmed' && e.name === attribute.name
          ) &&
          !attributeTarget?.conversion
        ) {
          detail = ['Property .' + field + ': ' + typeText, detail]
            .filter(Boolean)
            .join('\n');
          typeText = undefined;
        }
      } else if (member.kind === 'method') {
        const instance = await targets.instance(tag);
        const method =
          instance && (await checker.getTypeOfPropertyOfType(instance, field));
        if (method) {
          typeText = await checker.typeToString(method);
        }
      }
    } else if (attribute) {
      knownTarget = true;
      documentation = attribute.description;
    } else if (modifier === '.') {
      if (component) {
        return;
      }
      const instance = await targets.instance(tag);
      const property =
        instance && (await checker.getTypeOfPropertyOfType(instance, name));
      if (property) {
        typeText = await checker.typeToString(property);
      }
    } else {
      const native = targets.svg
        ? undefined
        : (await platform(tag)).attributes.get(name);
      const target = await targets.attribute(tag, name);
      if (!native && target.kind !== 'known') {
        return;
      }
      documentation = native?.description ?? target.description;
      typeText =
        native?.boolean || target.conversion === 'Boolean'
          ? 'boolean'
          : target.conversion === 'Number'
            ? 'number'
            : 'string';
    }
  }
  if (!targets.svg && !documentation && input.manifestDocumentation) {
    const entry = componentEntry(input.view, input.manifestDocumentation, tag);
    if (entry?.source === 'mixed') {
      const manifest = entry.documentation;
      if (kind === 'tag') documentation = manifest.description;
      else if (
        kind === 'property' &&
        (typeText || findMember(entry.component, name))
      ) {
        documentation = manifest.properties.find(
          (fact) => fact.name === name
        )?.description;
      } else if (
        kind === 'attribute' &&
        (await targets.attribute(tag, name)).resolution
      ) {
        documentation = manifest.attributes.find(
          (fact) => fact.name === name
        )?.description;
      } else if (kind === 'event') {
        const documented = manifest.events.find((fact) => fact.name === name);
        if (documented) {
          documentation = documented.description;
          knownTarget = true;
        }
      }
    }
  }
  if (!typeText && !documentation && !knownTarget) {
    return;
  }
  const signature =
    '(' + kind + ') ' + modifier + name + (typeText ? ': ' + typeText : '');
  return {
    range,
    signature,
    ...(typeText ? {typeText} : {}),
    ...(documentation ? {documentation} : {}),
    ...(detail ? {detail} : {}),
  };
}
