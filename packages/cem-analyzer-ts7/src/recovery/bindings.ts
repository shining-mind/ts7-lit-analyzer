import type {Attribute, CustomElementField} from 'custom-elements-manifest';
import {
  AnalysisCapability,
  markAnalysisIncomplete,
  type BindingEvidence,
  type WebComponentRecord,
} from '../contracts.js';
import {hintKey} from './manifest.js';
import type {ConfigurationWrite} from '../strategies/abstract.js';
import type {Recovery} from './recovery.js';

/** Reconcile each declared field after inheritance and before indexing names. */
export function bind(
  record: WebComponentRecord,
  recovery: Recovery,
  bases: readonly string[],
  uncertainMap: ConfigurationWrite | undefined
) {
  const owners = recovery.owners;
  const receiver = owners.get(record.declarationEvidence.id);
  if (!owners.size) return;
  const evidence: BindingEvidence[] = [];
  const declaration = record.declaration;
  const attributes = declaration.attributes ?? [];
  const displaced = new Set<string>();
  const claims: Attribute[] = [];
  let incomplete =
    !!receiver && (receiver.status !== 'read' || !!receiver.ambiguous);
  const lineage = new Set([record.declarationEvidence.id, ...bases]);
  const configurations = record.memberConfigurations ?? [];
  for (const member of record.members) {
    const name = member.memberName;
    const ownerId = member.declaration.id.replace(/\.[^.]+$/, '');
    const owner = owners.get(ownerId);
    lineage.add(ownerId);
    const config = configurations.find((c) => c.memberName === name);
    if (!owner && !config?.supplemental) continue;
    const field = declaration.members?.find(
      (m): m is CustomElementField => m.kind === 'field' && m.name === name
    );
    if (
      !field ||
      field.kind !== 'field' ||
      field.privacy === 'private' ||
      field.privacy === 'protected'
    )
      continue;
    const observed = owner?.fragment.attributes.find(
      (a) => a.fieldName === name
    );
    if (owner && observed && !config) {
      evidence.push({
        source: 'implementation',
        owner: ownerId,
        fileName: owner.path,
        memberName: name,
        name: observed.name,
        status: 'confirmed',
      });
    }
    const ownerName = owner?.fragment.declaration.exportName;
    const key =
      ownerName && owner && (owner.hints.size || receiver?.hints.size)
        ? hintKey(name, owner.path, ownerName)
        : undefined;
    const local = key ? owner?.hints.get(key) : undefined;
    const indirect =
      key && receiver && receiver.root === owner?.root
        ? receiver.hints.get(key)
        : undefined;
    const hint = local?.names.size ? local : (indirect ?? local);
    const documented = attributes.find(
      (a) => a.fieldName === name && a.description
    );
    const description = documented?.description ?? hint?.description;
    if (description) field.description ??= description;
    const ownerOptionsUnknown =
      config?.supplemental &&
      config.attribute.kind === 'unresolved' &&
      recovery.origins.get(config) === ownerId;
    if (config?.supplemental && !ownerOptionsUnknown) {
      if (receiver?.ambiguous) {
        incomplete = true;
        displaced.add(name);
        delete field.attribute;
        evidence.push({
          source: 'implementation',
          fileName: config.fileName,
          owner: ownerId,
          memberName: name,
          status: 'unverified',
        });
        continue;
      }
      const mapping = config.attribute;
      const status =
        mapping.kind === 'disabled'
          ? 'disabled'
          : mapping.kind === 'unresolved'
            ? 'unverified'
            : 'confirmed';
      evidence.push({
        source: 'implementation',
        fileName: config.fileName,
        owner: recovery.origins.get(config) ?? ownerId,
        memberName: name,
        status,
        ...('name' in mapping ? {name: mapping.name} : {}),
      });
      displaced.add(name);
      delete field.attribute;
      if ('name' in mapping) {
        field.attribute = mapping.name;
        claims.push({
          name: mapping.name,
          fieldName: name,
          ...(description ? {description} : {}),
        });
      }
    } else if (
      owner &&
      hint?.names.size &&
      (!uncertainMap || recovery.origins.get(uncertainMap) === ownerId) &&
      !owner.ambiguous &&
      (!config || ownerOptionsUnknown) &&
      !observed &&
      !receiver?.ambiguous
    ) {
      const aliases =
        local && indirect && local !== indirect
          ? local.names.union(indirect.names)
          : hint.names;
      const alias = [...aliases][0];
      const conflicts = attributes.some(
        (a) =>
          a.fieldName === name &&
          (aliases.size !== 1 || alias !== a.name) &&
          record.documentationEvidence?.some(
            (doc) =>
              doc.memberName === name &&
              doc.name === a.name &&
              (doc.tagName === 'attr' || doc.tagName === 'attribute')
          )
      );
      if (conflicts) {
        displaced.add(name);
        delete field.attribute;
      }
      const accepted = !conflicts && aliases.size === 1;
      incomplete = true;
      evidence.push({
        source: 'manifest',
        fileName: hint.fileName,
        owner: ownerId,
        memberName: name,
        status: accepted ? 'confirmed' : 'unverified',
        ...(accepted ? {name: alias} : {}),
      });
      if (accepted) {
        field.attribute = alias;
        claims.push({
          name: alias,
          fieldName: name,
          ...(description ? {description} : {}),
        });
      }
    } else if (owner?.status === 'blocked') incomplete = true;
  }
  for (const id of lineage) {
    const owner = owners.get(id);
    if (!owner) continue;
    if (owner.status !== 'read') incomplete = true;
    if (
      !owner.manifestFile ||
      receiver?.status !== 'absent' ||
      receiver.ambiguous
    )
      continue;
    for (const attribute of owner.standalone ?? []) {
      if (
        claims.some((c) => c.name === attribute.name) ||
        attributes.some((a) => a.name === attribute.name)
      )
        continue;
      claims.push({...attribute});
      evidence.push({
        source: 'manifest',
        fileName: owner.manifestFile,
        owner: id,
        name: attribute.name,
        status: 'confirmed',
      });
    }
  }
  if (!receiver && !evidence.length && !incomplete) return;
  if (receiver?.ambiguous) {
    record.memberConfigurations = configurations.filter(
      (item) => !item.supplemental
    );
  }
  const standalone = new Set(
    record.documentationEvidence
      ?.filter(
        (e) =>
          !e.memberName && (e.tagName === 'attr' || e.tagName === 'attribute')
      )
      .map((e) => e.name)
  );
  const remaining = attributes.filter(
    (a) =>
      !a.fieldName ||
      !displaced.has(a.fieldName) ||
      (standalone.has(a.name) && a.fieldName === a.name)
  );
  const active: Attribute[] = [];
  for (const [name, items] of Map.groupBy(
    [...claims, ...remaining],
    (a) => a.name
  )) {
    const fields = new Set(
      items
        .map((a) => a.fieldName)
        .filter((field) => field && !(field === name && standalone.has(name)))
    );
    if (fields.size > 1) {
      incomplete = true;
      for (const item of evidence)
        if (item.name === name) item.status = 'unverified';
      for (const member of declaration.members ?? [])
        if (
          member.kind === 'field' &&
          'attribute' in member &&
          member.attribute === name
        )
          delete member.attribute;
      continue;
    }
    const item = {...items[0]};
    if (
      standalone.has(name) &&
      item.fieldName === name &&
      !claims.some((claim) => claim.name === name)
    ) {
      delete item.fieldName;
    }
    const description = items.find((a) => a.description)?.description;
    active.push(description ? {...item, description} : item);
  }
  declaration.attributes = active;
  if (evidence.length) record.bindingEvidence = evidence;
  if (incomplete) {
    markAnalysisIncomplete(record.analysis, AnalysisCapability.attributes);
    record.analysis.issues.push({
      code: 'attribute-metadata-unavailable',
      message:
        'Cannot verify all attribute mappings for ' + declaration.name + '.',
      fileName: record.declarationEvidence.fileName,
      range: record.declarationEvidence.range,
    });
  }
}
