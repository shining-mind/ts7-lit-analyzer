import {SymbolFlags, TypeFlags, type Type} from 'typescript/async';
import type {WebComponentRecord} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import type {SourceRange} from '../contracts.js';
import {
  findEvent,
  findMember,
  memberDeclaration,
  resolveAttribute,
} from '../registry.js';
import type {PropertyDefinition} from './analysis.js';
import {settleAll} from './binding-context.js';
import {projectTemplateEdits} from './edit-projection.js';
import {encodeValue, type MarkupPosition} from './markup-position.js';
import type {SemanticInput} from './semantics/context.js';
import {Targets, type AttributeTarget} from './semantics/targets.js';
import {acceptsBoolean} from './lit-binding.js';

export interface MarkupCompletion {
  kind:
    'tag' | 'property' | 'attribute' | 'toggle' | 'event' | 'literal' | 'slot';
  label: string;
  insertText: string;
  range: SourceRange;
  documentation?: string;
  typeText?: string;
}

export interface MarkupHover {
  range: SourceRange;
  signature: string;
  typeText?: string;
  detail?: string;
  documentation?: string;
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
  const {tags, globals} = await import('./html-data.js');
  const native = tags.find(([name]) => name === tag);
  const attributes = new Map(
    [...globals, ...(native?.[2] ?? [])].map((item) => [item[0], item])
  );
  return {native, attributes};
}

function bindingKey(raw: string) {
  return /^[.@]/.test(raw) ? raw : raw.replace(/^\?/, '').toLowerCase();
}

export async function completeMarkup(
  position: MarkupPosition,
  input: SemanticInput
) {
  const {tagName: tag, modifier, range} = position;
  const targets = new Targets(input);
  const items = new Map<string, MarkupCompletion>();
  function add(
    kind: MarkupCompletion['kind'],
    label: string,
    documentation?: string,
    typeText?: string,
    insertText = label
  ) {
    if (
      kind !== 'literal' &&
      kind !== 'slot' &&
      !/^[\p{L}_$][\p{L}\d_:.$-]*$/u.test(label)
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
  return [...items.values()].sort((a, b) => a.label.localeCompare(b.label));
}

type AddChoice = (
  kind: MarkupCompletion['kind'],
  label: string,
  documentation?: string,
  typeText?: string,
  insertText?: string
) => void;

async function tagNames(targets: Targets, add: AddChoice) {
  const input = targets.context;
  const {tags} = await import('./html-data.js');
  for (const [name, description] of tags) {
    add('tag', name, description);
  }
  for (const component of input.view.components()) {
    for (const registration of component.registrations) {
      if (!targets.conflict(registration.tagName)) {
        add('tag', registration.tagName, component.declaration.description);
      }
    }
  }
}

async function valueChoices(
  position: MarkupPosition,
  targets: Targets,
  add: AddChoice
) {
  const {tagName: tag, range} = position;
  const component = targets.component(tag);
  const input = targets.context;

  const {name, quote, document, start, end} = position;
  const slot = name === 'slot';
  const mapped = component && resolveAttribute(component, name);
  let values: readonly string[];
  if (slot) {
    if (!position.parent) return;
    const slots = targets.component(position.parent)?.declaration.slots ?? [];
    values = slots.map((item) => item.name).filter(Boolean);
  } else {
    const target = await targets.attribute(tag, name);
    values = mapped
      ? [...(await literalValues(target))]
      : target.keywords
        ? [...target.keywords]
        : ((await platform(tag)).attributes.get(name)?.[3] ?? []);
  }
  if (!values.length) return;
  const source = await input.checks.source();
  if (source) {
    for (const value of values) {
      const newText = encodeValue(value, !!quote);
      if (newText === undefined) {
        continue;
      }
      const projected = projectTemplateEdits(
        document,
        [{range: {start, end}, newText}],
        source.text
      );
      if (
        projected.ok &&
        projected.edits[0]?.range.start === range.start &&
        projected.edits[0]?.range.end === range.end
      ) {
        add(slot ? 'slot' : 'literal', value, undefined, undefined, newText);
      }
    }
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
  } else if ((await platform(tag)).native) {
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

async function attributeNames(
  position: MarkupPosition,
  targets: Targets,
  available: (name: string) => boolean,
  add: AddChoice
) {
  const {tagName: tag, modifier} = position;
  const component = targets.component(tag);
  const declaration = component?.declaration;
  const {attributes} = await platform(tag);
  if (modifier === '@') {
    for (const [name, description] of attributes.values()) {
      if (name.startsWith('on') && available(name.slice(2))) {
        add('event', name.slice(2), description);
      }
    }
    if (component) {
      const events = component.declaration.events ?? [];
      await settleAll(
        events.map(async (event) => {
          if (available(event.name)) {
            const type = await eventTypeText(component, event.name, targets);
            add('event', event.name, event.description, type);
          }
        })
      );
    }
  } else {
    const toggle = modifier === '?';
    for (const [name, description, boolean] of attributes.values()) {
      if (
        available(name) &&
        (!toggle || boolean) &&
        !name.startsWith('on') &&
        !(component && resolveAttribute(component, name))
      ) {
        add(toggle ? 'toggle' : 'attribute', name, description);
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

export function markupDefinition(
  position: MarkupPosition,
  input: SemanticInput
): PropertyDefinition | undefined {
  const {tagName, modifier, name, range} = position;
  const component = new Targets(input).component(tagName);
  if (!component || modifier === '@') {
    return;
  }
  const field =
    modifier === '.'
      ? name
      : resolveAttribute(component, name)?.attribute.fieldName;
  const target =
    position.kind === 'tag'
      ? component.declarationEvidence
      : field
        ? memberDeclaration(component, field)
        : undefined;
  if (target?.identifierRange) {
    return {originRange: range, target};
  }
  return undefined;
}

async function aliasDisplay(type: Type, input: SemanticInput) {
  const {checker} = input.checks;
  const array = type.isTypeReference() && (await checker.isArrayType(type));
  const element = array ? (await checker.getTypeArguments(type))[0] : type;
  if (!element) {
    return;
  }
  const alias = await element.getAliasSymbol();
  if (!alias || !element.isUnionType()) {
    return;
  }
  const members = await element.getTypes();
  if (
    members.length > 12 ||
    !members.every((member) => member.isStringLiteralType())
  ) {
    return;
  }
  const literals = new Set(
    members.map((member) => JSON.stringify(member.value))
  );
  const detail = 'type ' + alias.name + ' = ' + [...literals].join(' | ');
  if (detail.length <= 256) {
    return {detail, display: alias.name + (array ? '[]' : '')};
  }
  return undefined;
}

export async function markupHover(
  position: MarkupPosition,
  input: SemanticInput
): Promise<MarkupHover | undefined> {
  const {tagName: tag, modifier, name, range} = position;
  const targets = new Targets(input);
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
  if (position.kind === 'tag') {
    const native = (await platform(tag)).native;
    if (!component && !native) {
      return;
    }
    knownTarget = true;
    kind = 'tag';
    documentation = component?.declaration.description ?? native?.[1];
    typeText = component?.declaration.name;
  } else if (modifier === '@') {
    kind = 'event';
    const custom = component && findEvent(component, name);
    if (custom) {
      knownTarget = true;
      typeText = await eventTypeText(component, name, targets);
      documentation = custom.description;
    } else {
      const events = await targets.global('HTMLElementEventMap');
      const event =
        events && (await checker.getTypeOfPropertyOfType(events, name));
      if (event) {
        typeText = await checker.typeToString(event);
      }
      documentation = (await platform(tag)).attributes.get('on' + name)?.[1];
    }
  } else {
    const attribute =
      component && modifier !== '.'
        ? resolveAttribute(component, name)?.attribute
        : undefined;
    const field = modifier === '.' ? name : attribute?.fieldName;
    if (modifier === '.') {
      kind = 'property';
    }
    if (component && field) {
      const member = findMember(component, field);
      if (!member) {
        return;
      }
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
      } else if (member.kind === 'method') {
        const instance = await targets.instance(tag);
        const method =
          instance && (await checker.getTypeOfPropertyOfType(instance, field));
        if (method) {
          typeText = await checker.typeToString(method);
        }
      }
    } else if (attribute) {
      documentation = attribute.description;
    } else if (modifier === '.') {
      const instance = await targets.instance(tag);
      const property =
        instance && (await checker.getTypeOfPropertyOfType(instance, name));
      if (property) {
        typeText = await checker.typeToString(property);
      }
    } else {
      const native = (await platform(tag)).attributes.get(name);
      const target = await targets.attribute(tag, name);
      if (!native && target.kind !== 'known') {
        return;
      }
      documentation = native?.[1];
      typeText =
        native?.[2] || target.conversion === 'Boolean'
          ? 'boolean'
          : target.conversion === 'Number'
            ? 'number'
            : 'string';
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
