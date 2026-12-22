import {
  AnalysisCapability,
  type AnalysisIssue,
  type DiscoveryResult,
  type ProjectIdentity,
  type WebComponentRecord,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import type {
  Attribute,
  ClassMember,
  CustomElementField,
  Event,
  Reference,
  Slot,
} from 'custom-elements-manifest';

import {
  countWork,
  type ManifestClassDocumentation,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {DeclarationEvidence} from '@ts7-lit-analyzer/cem-analyzer-ts7';

/**
 * An immutable, snapshot-scoped index over discovery records. Records are
 * adopted from the engine without adaptation; the view only indexes them and
 * never traverses TypeScript ASTs or dereferences semantic handles.
 */
export interface RegistryView {
  readonly project: ProjectIdentity;
  readonly snapshotId: string;
  readonly generation: number;
  readonly containsOverlays: boolean;
  readonly overlayFiles: readonly string[];
  readonly issues: readonly AnalysisIssue[];
  /** File identities checked for unresolved imports on a supplied program. */
  readonly observedImporters?: readonly string[];
  readonly moduleResolutionFallbackCount?: number;
  components(): readonly WebComponentRecord[];
  byTagName(tagName: string): WebComponentRecord | undefined;
  byDeclarationId(declarationId: string): WebComponentRecord | undefined;
}

interface Positions {
  tags: ReadonlyMap<string, number>;
  declarations: ReadonlyMap<string, number>;
}

export type ComponentEntry =
  | {
      readonly source: 'manifest';
      readonly documentation: ManifestClassDocumentation;
    }
  | {readonly source: 'discovery'; readonly component: WebComponentRecord}
  | {
      readonly source: 'mixed';
      readonly component: WebComponentRecord;
      readonly documentation: ManifestClassDocumentation;
    };

/** Publishes the presentation entry for the same project registry without
 * inserting speculative evidence into its semantic view. */
export function componentEntry(
  view: RegistryView | undefined,
  documentation: readonly ManifestClassDocumentation[],
  tag: string
): ComponentEntry | undefined {
  const component = view?.byTagName(tag);
  const candidates = documentation.filter((item) => item.tags.includes(tag));
  if (!view) {
    const [candidate] = candidates;
    if (candidate && candidates.length === 1)
      return {source: 'manifest', documentation: candidate};
    return;
  }
  if (!component) return;
  const evidence = component.declarationEvidence;
  const owner = component.manifestClassEvidence?.find(
    ({declarationId}) => declarationId === evidence.id
  );
  const exact = candidates.filter(
    (item) =>
      (!evidence.package || item.packageRoot === evidence.package.realPath) &&
      (((item.declarationFile === evidence.fileName ||
        item.module === evidence.fileName) &&
        (item.className === evidence.exportName ||
          item.className === component.declaration.name)) ||
        (owner?.module === item.module &&
          owner.className === item.className &&
          owner.packageRoot === item.packageRoot &&
          item.reexports?.some(({module, name}) =>
            component.consumerProvenance?.some(
              (route) => route.module === module && route.exportName === name
            )
          )))
  );
  const [candidate] = exact;
  if (!candidate || exact.length !== 1) return {source: 'discovery', component};

  const fields = component.publicFields && new Set(component.publicFields);
  const attributes = candidate.attributes.filter((fact) => {
    if (!fact.field) return true;
    if (fields && !fields.has(fact.field)) return false;
    if (
      component.bindingEvidence?.some(
        (binding) =>
          binding.source === 'implementation' &&
          binding.memberName === fact.field &&
          (binding.status === 'disabled' ||
            (binding.status === 'confirmed' && binding.name !== fact.name))
      )
    )
      return false;
    if (
      component.memberConfigurations?.some(
        (config) =>
          !config.supplemental &&
          config.owner &&
          config.memberName === fact.field &&
          (config.attribute.kind === 'disabled' ||
            ('name' in config.attribute && config.attribute.name !== fact.name))
      )
    )
      return false;
    return true;
  });
  const properties = fields
    ? candidate.properties.filter(({name}) => fields.has(name))
    : candidate.properties;
  const confirmedOwner = ({
    declaredBy,
  }: ManifestClassDocumentation['events'][number]) => {
    if (!declaredBy) return false;
    if (
      declaredBy.module === candidate.module &&
      declaredBy.className === candidate.className
    )
      return true;
    return component.manifestClassEvidence?.some(
      (base) =>
        base.declarationId !== evidence.id &&
        base.module === declaredBy.module &&
        base.className === declaredBy.className &&
        (!base.packageRoot || base.packageRoot === candidate.packageRoot)
    );
  };
  const events = candidate.events.filter(confirmedOwner);
  const cssProperties = candidate.cssProperties.filter(confirmedOwner);
  return {
    source: 'mixed',
    component,
    documentation: {
      ...candidate,
      attributes,
      properties,
      events,
      cssProperties,
    },
  };
}

// A position carries no source, type or view. Registration and file lookups
// can share it across generations whose ordered keys have not changed.
const positions = new WeakMap<RegistryView, Positions>();

export function registrationLayout(view: RegistryView): object {
  return positions.get(view) ?? view;
}

function index(records: readonly WebComponentRecord[]): Positions {
  countWork('lookupRecords', records.length);
  const tags = new Map<string, number>();
  const declarations = new Map<string, number>();
  for (const [i, record] of records.entries()) {
    declarations.set(record.declarationEvidence.id, i);
    const primary = record.declaration.tagName;
    if (primary && !tags.has(primary)) tags.set(primary, i);
    for (const {tagName} of record.registrations)
      if (!tags.has(tagName)) tags.set(tagName, i);
  }
  return {tags, declarations};
}

function sameKeys(record: WebComponentRecord, prior: WebComponentRecord) {
  return (
    record === prior ||
    (record.declarationEvidence.id === prior.declarationEvidence.id &&
      record.declarationEvidence.fileName ===
        prior.declarationEvidence.fileName &&
      record.declaration.tagName === prior.declaration.tagName &&
      record.registrations.length === prior.registrations.length &&
      record.registrations.every(
        ({tagName, scope}, i) =>
          tagName === prior.registrations[i].tagName &&
          scope === prior.registrations[i].scope
      ))
  );
}

/** Only an engine session can supply the preceding immutable result. */
export function successorView(
  result: DiscoveryResult,
  previous?: RegistryView
): RegistryView {
  const prior = previous && positions.get(previous);
  if (prior && previous.project.id === result.project.id) {
    const records = previous.components();
    if (
      records.length === result.components.length &&
      result.components.every((record, i) => sameKeys(record, records[i]))
    )
      return makeView(result, prior);
  }
  return createRegistryView(result);
}

export function createRegistryView(result: DiscoveryResult): RegistryView {
  return makeView(result, index(result.components));
}

function makeView(result: DiscoveryResult, layout: Positions): RegistryView {
  const at = (i: number | undefined) =>
    i === undefined ? undefined : result.components[i];
  const view: RegistryView = {
    project: result.project,
    snapshotId: result.snapshotId,
    generation: result.generation,
    containsOverlays: result.containsOverlays,
    overlayFiles: result.overlayFiles,
    issues: result.issues,
    ...(result.observedImporters && {
      observedImporters: result.observedImporters,
    }),
    ...(result.moduleResolutionFallbackCount !== undefined
      ? {moduleResolutionFallbackCount: result.moduleResolutionFallbackCount}
      : {}),
    components: () => result.components,
    byTagName: (tagName) => at(layout.tags.get(tagName)),
    byDeclarationId: (declarationId) =>
      at(layout.declarations.get(declarationId)),
  };
  positions.set(view, layout);
  return view;
}

export function findMember(
  record: WebComponentRecord,
  memberName: string
): ClassMember | undefined {
  return record.declaration.members?.find(
    (member) => member.name === memberName
  );
}

export function findProperty(
  record: WebComponentRecord,
  propertyName: string
): CustomElementField | undefined {
  const member = findMember(record, propertyName);
  return member?.kind === 'field' ? member : undefined;
}

export interface AttributeResolution {
  attribute: Attribute;
  property?: CustomElementField;
}

export function resolveAttribute(
  record: WebComponentRecord,
  attributeName: string
): AttributeResolution | undefined {
  const attribute = record.declaration.attributes?.find(
    (candidate) => candidate.name === attributeName
  );
  if (!attribute) return undefined;
  const property = attribute.fieldName
    ? findProperty(record, attribute.fieldName)
    : undefined;
  return {attribute, ...(property ? {property} : {})};
}

export function findEvent(
  record: WebComponentRecord,
  eventName: string
): Event | undefined {
  return record.declaration.events?.find((event) => event.name === eventName);
}

export function findSlot(
  record: WebComponentRecord,
  slotName: string
): Slot | undefined {
  return record.declaration.slots?.find((slot) => slot.name === slotName);
}

export function superclassReference(
  record: WebComponentRecord
): Reference | undefined {
  return record.declaration.superclass;
}

export function memberDeclaration(
  record: WebComponentRecord,
  memberName: string
): DeclarationEvidence | undefined {
  return record.members.find((member) => member.memberName === memberName)
    ?.declaration;
}

export type CapabilityStatus = 'complete' | 'incomplete' | 'not-collected';

export function capabilityStatus(
  record: WebComponentRecord,
  capability: number
): CapabilityStatus {
  if (record.analysis.complete & capability) return 'complete';
  if (record.analysis.incomplete & capability) return 'incomplete';
  return 'not-collected';
}

export type MetadataCoverage =
  'documented' | 'undocumented' | 'incomplete' | 'not-collected';

/**
 * Optional metadata coverage distinguishes documented facts from undocumented
 * emptiness. Without a manifest, an empty complete capability means metadata is
 * undocumented, never a confirmed absence.
 */
export function optionalMetadataCoverage(
  record: WebComponentRecord,
  capability: number
): MetadataCoverage {
  const status = capabilityStatus(record, capability);
  if (status !== 'complete') return status;
  return metadataItems(record, capability).length > 0
    ? 'documented'
    : 'undocumented';
}

function metadataItems(
  record: WebComponentRecord,
  capability: number
): readonly unknown[] {
  const declaration = record.declaration;
  if (capability === AnalysisCapability.events) {
    return declaration.events ?? [];
  }
  if (capability === AnalysisCapability.slots) {
    return declaration.slots ?? [];
  }
  if (capability === AnalysisCapability.css) {
    return [
      ...(declaration.cssParts ?? []),
      ...(declaration.cssProperties ?? []),
      ...(declaration.cssStates ?? []),
    ];
  }
  return [];
}
