import type {WebComponentRecord} from '@ts7-lit-analyzer/cem-analyzer-ts7';

function eventRanks(component: WebComponentRecord) {
  const ranks = new Map<string, number>();
  for (const event of component.declaration.events ?? []) {
    ranks.set(event.name, event.inheritedFrom ? 1 : 0);
  }

  const local = new Set<string>();
  for (const entry of [
    ...(component.documentationEvidence ?? []),
    ...(component.eventDispatches ?? []),
  ]) {
    if (
      !entry.name ||
      !ranks.has(entry.name) ||
      ('tagName' in entry &&
        entry.kind !== 'inline-event' &&
        entry.tagName !== 'fires' &&
        entry.tagName !== 'event')
    ) {
      continue;
    }

    if (!entry.inheritanceDepth) {
      local.add(entry.name);
    }
    ranks.set(entry.name, local.has(entry.name) ? 0 : 1);
  }

  return ranks;
}

function memberRanks(component: WebComponentRecord, properties: boolean) {
  const owner = component.declarationEvidence;
  const fields = new Map<string, number>();
  for (const member of component.declaration.members ?? []) {
    fields.set(member.name, member.inheritedFrom ? 1 : 0);
  }

  if (properties) {
    return fields;
  }

  const ranks = new Map<string, number>();
  for (const attr of component.declaration.attributes ?? []) {
    const inherited =
      attr.inheritedFrom || (attr.fieldName && fields.get(attr.fieldName));
    ranks.set(attr.name, inherited ? 1 : 0);
  }

  // A subclass can change an alias without redeclaring the property.
  for (const {
    attribute,
    owner: declaringClass,
  } of component.memberConfigurations ?? []) {
    if ('name' in attribute && declaringClass) {
      ranks.set(attribute.name, declaringClass === owner.id ? 0 : 1);
    }
  }

  for (const evidence of component.bindingEvidence ?? []) {
    if (evidence.status === 'confirmed' && evidence.name) {
      ranks.set(evidence.name, evidence.owner === owner.id ? 0 : 1);
    }
  }

  return ranks;
}

/** Rank only the candidates selected by the current completion request. */
export function bindingOrder(component: WebComponentRecord, modifier: string) {
  const ranks =
    modifier === '@'
      ? eventRanks(component)
      : memberRanks(component, modifier === '.');
  return (a: string, b: string) =>
    (ranks.get(a) ?? 2) - (ranks.get(b) ?? 2) || a.localeCompare(b);
}
