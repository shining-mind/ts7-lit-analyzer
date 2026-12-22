import type {Attribute} from 'custom-elements-manifest';
import type {RegistrationEvidence} from '../contracts.js';
import {local, object, json, type Artifacts} from './artifacts.js';

export interface Hint {
  memberName: string;
  fileName: string;
  names: Set<string>;

  description?: string;
}

export function readManifest(
  store: Artifacts,
  root: string,
  pkg: Record<string, unknown>
) {
  const file = manifestPath(store, root, pkg);
  if (!file) return;
  return parseManifest(
    store,
    root,
    pkg.name,
    file,
    store.readManifest(root, file)
  );
}

export async function readStartupManifest(
  store: Artifacts,
  root: string,
  pkg: Record<string, unknown>
) {
  const file = manifestPath(store, root, pkg);
  if (!file) return;
  return parseManifest(
    store,
    root,
    pkg.name,
    file,
    await store.readStartupManifest(root, file),
    true
  );
}

function manifestPath(
  store: Artifacts,
  root: string,
  pkg: Record<string, unknown>
) {
  const explicit = store.options.manifests;
  const name = pkg.name;
  const path =
    explicit && typeof name === 'string' && Object.hasOwn(explicit, name)
      ? explicit[name]
      : pkg.customElements;
  if (typeof path !== 'string') return;
  const file = local(root, root, path);
  if (!file || !file.endsWith('.json')) return;
  return file;
}

function parseManifest(
  store: Artifacts,
  root: string,
  name: unknown,
  file: string,
  input: ReturnType<Artifacts['readManifest']>,
  includeExports = false
) {
  if (input.status !== 'read') return;
  store.options.observe?.('parses');
  const data = json(input.text);
  if (!data || data.schemaVersion !== '1.0.0' || !Array.isArray(data.modules))
    return;
  const modules = new Map<string, Record<string, unknown>[]>();
  const exports = new Map<string, Set<string>>();
  const aliases = new Map<string, Map<string, Set<string>>>();
  const definitions = new Map<string, Set<string>>();
  function define(module: string, name: string, tag: unknown) {
    if (typeof tag !== 'string' || !tag.includes('-') || /[\s<>]/.test(tag))
      return;
    const owners = definitions.get(tag) ?? new Set<string>();
    owners.add(module + '#' + name);
    definitions.set(tag, owners);
  }
  for (const module of data.modules) {
    if (
      !object(module) ||
      module.kind !== 'javascript-module' ||
      typeof module.path !== 'string'
    )
      continue;
    const id = local(root, root, module.path);
    if (!id) continue;
    const declarations = modules.get(id) ?? [];
    if (Array.isArray(module.declarations))
      for (const decl of module.declarations) {
        if (!object(decl)) continue;
        declarations.push(decl);
        if (
          decl.kind === 'class' &&
          typeof decl.name === 'string' &&
          decl.customElement !== false
        )
          define(id, decl.name, decl.tagName);
      }
    if (Array.isArray(module.exports))
      for (const item of module.exports) {
        if (
          !object(item) ||
          (item.kind !== 'custom-element-definition' && item.kind !== 'js') ||
          !object(item.declaration)
        )
          continue;
        const ref = item.declaration;
        if (
          typeof ref.name !== 'string' ||
          (ref.package !== undefined && ref.package !== name)
        )
          continue;
        const target =
          ref.module === undefined
            ? id
            : typeof ref.module === 'string' && local(root, root, ref.module);
        if (!target) continue;
        if (item.kind === 'custom-element-definition') {
          define(target, ref.name, item.name);
          if (includeExports) {
            const reachable = exports.get(id) ?? new Set<string>();
            reachable.add(target + '#' + ref.name);
            exports.set(id, reachable);
          }
        } else if (includeExports && typeof item.name === 'string') {
          const names = aliases.get(id) ?? new Map<string, Set<string>>();
          const references = names.get(item.name) ?? new Set<string>();
          references.add(target + '#' + ref.name);
          names.set(item.name, references);
          aliases.set(id, names);
        }
      }
    modules.set(id, declarations);
  }
  const registrations = new Map<string, RegistrationEvidence[]>();
  for (const [tagName, owners] of definitions) {
    if (owners.size !== 1) continue;
    const [key] = owners;
    const entries = registrations.get(key) ?? [];
    entries.push({
      tagName,
      fileName: file,
      range: {start: 0, end: input.text.length},
      scope: 'global',
      strategy: 'manifest',
    });
    registrations.set(key, entries);
  }
  return {
    file,
    modules,
    exports,
    aliases,
    root,
    packageName: name,
    registrations,
  };
}

export type Manifest = ReturnType<typeof readManifest>;

export function hintKey(member: string, path: string, owner: string) {
  return JSON.stringify([member, path, owner]);
}

export function hints(manifest: Manifest, path: string, name: string) {
  const records = manifest?.modules
    .get(path)
    ?.filter((d) => d.name === name && d.kind === 'class');
  const result = new Map<string, Hint>();
  const standalone: Attribute[] = [];
  const registrations = manifest?.registrations.get(path + '#' + name) ?? [];
  const facts = {fields: result, standalone, registrations};
  if (!manifest || !records?.length) return facts;
  if (records.length !== 1) return {...facts, registrations: []};
  const fileName = manifest.file;
  const [record] = records;
  const {root, packageName} = manifest;
  function add(
    memberName: unknown,
    alias: unknown,
    description: unknown,
    inherited: unknown
  ) {
    if (typeof memberName !== 'string' || !memberName) return;
    let key = hintKey(memberName, path, name);
    if (inherited !== undefined) {
      if (
        !object(inherited) ||
        typeof inherited.module !== 'string' ||
        typeof inherited.name !== 'string' ||
        (inherited.package && inherited.package !== packageName)
      )
        return;
      const path = local(root, root, inherited.module);
      if (!path) return;
      key = hintKey(memberName, path, inherited.name);
    }
    const item: Hint = result.get(key) ?? {
      memberName,
      fileName,
      names: new Set(),
    };
    if (typeof alias === 'string' && alias) item.names.add(alias);
    if (typeof description === 'string' && description)
      item.description ??= description;
    result.set(key, item);
  }
  if (Array.isArray(record.members)) {
    for (const field of record.members) {
      if (
        object(field) &&
        field.kind === 'field' &&
        !field.static &&
        (!field.privacy || field.privacy === 'public')
      )
        add(
          field.name,
          field.attribute,
          field.description,
          field.inheritedFrom
        );
    }
  }
  if (Array.isArray(record.attributes)) {
    for (const attr of record.attributes) {
      if (!object(attr)) continue;
      if (
        attr.fieldName === undefined &&
        attr.inheritedFrom === undefined &&
        typeof attr.name === 'string' &&
        attr.name
      ) {
        standalone.push({
          name: attr.name,
          ...(typeof attr.description === 'string'
            ? {description: attr.description}
            : {}),
        });
      } else
        add(attr.fieldName, attr.name, attr.description, attr.inheritedFrom);
    }
  }
  return facts;
}
