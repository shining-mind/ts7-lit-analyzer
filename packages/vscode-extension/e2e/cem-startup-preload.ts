import {readFileSync, realpathSync} from 'node:fs';
import {join} from 'node:path';
import {
  Artifacts,
  json,
  local,
  object,
} from '../../cem-analyzer-ts7/dist/recovery/artifacts.js';
import {
  readManifest,
  type Manifest,
} from '../../cem-analyzer-ts7/dist/recovery/manifest.js';

export const runtimeWork = {reads: 0, bytes: 0, parses: 0, reused: 0};
let pending: {manifest: NonNullable<Manifest>; expected: string} | undefined;

export function takePreloadedManifest(
  root: string,
  file: string,
  name: string,
  text: string
) {
  if (
    !pending ||
    pending.manifest.root !== root ||
    pending.manifest.file !== file ||
    pending.manifest.packageName !== name
  ) {
    return;
  }

  const {manifest, expected} = pending;
  pending = undefined;
  if (text === expected) {
    runtimeWork.reused++;
    return manifest;
  }
  return undefined;
}

export function preloadManifest(
  packageDirectory: string,
  mode: 'early' | 'css'
) {
  const work = {reads: 0, bytes: 0, parses: 0};
  const root = realpathSync.native(packageDirectory);
  const pkg: unknown = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8')
  );
  if (!object(pkg)) throw new Error('Invalid package metadata');
  const artifacts = new Artifacts(
    {
      observe(event, bytes = 0) {
        work[event]++;
        work.bytes += bytes;
      },
    },
    new Map()
  );
  if (mode === 'css') {
    const variables = readCssVariables(artifacts, root, pkg);
    return {components: new Map(), variables, work};
  }

  const manifest = readManifest(artifacts, root, pkg);
  const variables = cssVariables(manifest?.modules.values() ?? []);
  const components = new Map<string, Set<string>>();
  if (manifest && mode === 'early') {
    const input = artifacts.readManifest(root, manifest.file);
    if (input.status !== 'read') throw new Error('Missing preloaded text');
    pending = {manifest, expected: input.text};
    for (const [owner, registrations] of manifest.registrations) {
      const split = owner.lastIndexOf('#');
      const attributes = candidateAttributes(
        manifest,
        owner.slice(0, split),
        owner.slice(split + 1)
      );
      for (const {tagName} of registrations)
        components.set(tagName, attributes);
    }
  }

  return {components, variables, work};
}

function readCssVariables(
  artifacts: Artifacts,
  root: string,
  pkg: Record<string, unknown>
) {
  const file =
    typeof pkg.customElements === 'string'
      ? local(root, root, pkg.customElements)
      : undefined;
  if (!file?.endsWith('.json')) return new Set();
  const input = artifacts.readManifest(root, file);
  if (input.status !== 'read') return new Set();
  artifacts.options.observe?.('parses');
  const data = json(input.text);
  if (data?.schemaVersion !== '1.0.0' || !Array.isArray(data.modules))
    return new Set();
  const declarations = data.modules
    .filter(
      (module) =>
        object(module) &&
        module.kind === 'javascript-module' &&
        typeof module.path === 'string' &&
        local(root, root, module.path) &&
        Array.isArray(module.declarations)
    )
    .map((module) =>
      object(module) && Array.isArray(module.declarations)
        ? module.declarations
        : []
    );
  return cssVariables(declarations);
}

function cssVariables(declarationsByModule: Iterable<unknown[]>) {
  const names = new Set<string>();
  for (const declarations of declarationsByModule) {
    for (const declaration of declarations) {
      if (
        !object(declaration) ||
        declaration.kind !== 'class' ||
        !Array.isArray(declaration.cssProperties)
      ) {
        continue;
      }

      for (const property of declaration.cssProperties) {
        if (
          object(property) &&
          typeof property.name === 'string' &&
          property.name.startsWith('--')
        ) {
          names.add(property.name);
        }
      }
    }
  }

  return names;
}

function candidateAttributes(
  manifest: NonNullable<Manifest>,
  path: string | undefined,
  name: string | undefined
) {
  const fields = new Set<string>();
  const visited = new Set<string>();
  while (path && name) {
    const key = `${path}#${name}`;
    const records = manifest.modules
      .get(path)
      ?.filter((decl) => decl.kind === 'class' && decl.name === name);
    if (visited.has(key) || records?.length !== 1) break;
    visited.add(key);
    const [record] = records;
    for (const attribute of Array.isArray(record.attributes)
      ? record.attributes
      : []) {
      if (
        object(attribute) &&
        typeof attribute.name === 'string' &&
        attribute.name
      ) {
        fields.add(attribute.name);
      }
    }

    const base = record.superclass;
    if (
      !object(base) ||
      (base.package !== undefined && base.package !== manifest.packageName)
    ) {
      break;
    }
    if (base.module !== undefined) {
      if (typeof base.module !== 'string') break;
      path = local(manifest.root, manifest.root, base.module);
    }
    name = typeof base.name === 'string' ? base.name : undefined;
  }

  return fields;
}
