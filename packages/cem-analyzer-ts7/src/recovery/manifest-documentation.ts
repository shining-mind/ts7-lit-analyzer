import {existsSync} from 'node:fs';
import {dirname, isAbsolute, relative, sep} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import type {Project} from 'typescript/async';
import type {MetadataOptions} from '../contracts.js';
import {
  directRuntimeImports,
  findPackageManifests,
} from '../graph/module-graph.js';
import {readProgramSource} from '../work.js';
import {
  Artifacts,
  json,
  local,
  object,
  type ManifestReadBudget,
} from './artifacts.js';
import {hints, readStartupManifest, type Manifest} from './manifest.js';
import {entry} from './resolution.js';

export interface DocumentedName {
  readonly name: string;
  readonly description?: string;
  readonly field?: string;
  readonly declaredBy?: {module: string; className: string};
}

export interface ManifestClassDocumentation {
  readonly module: string;
  readonly manifestFile?: string;
  readonly className: string;
  readonly packageRoot: string;
  readonly declarationFile?: string;
  readonly reexports?: readonly {module: string; name: string}[];
  readonly tags: readonly string[];
  readonly description?: string;
  readonly properties: readonly DocumentedName[];
  readonly attributes: readonly DocumentedName[];
  readonly events: readonly DocumentedName[];
  readonly slots: readonly DocumentedName[];
  readonly cssParts: readonly DocumentedName[];
  readonly cssProperties: readonly DocumentedName[];
  readonly cssStates: readonly DocumentedName[];
}

/** Local evidence for one validated consumer. It carries no checker authority. */
export async function collectManifestDocumentation(
  project: Project,
  fileName: string,
  overlays: ReadonlyMap<string, string>,
  options: MetadataOptions = {},
  previous?: ManifestDocumentationInput,
  workspace?: string,
  budget?: ManifestReadBudget
): Promise<ManifestDocumentationInput | undefined> {
  const file = await readProgramSource(project.program, fileName);
  if (!file || file.isDeclarationFile) return;
  const imports = await directRuntimeImports(project, file, existsSync);
  const conditions = project.parsedCommandLine.options.customConditions ?? [];
  const nearest = findPackageManifests([file.fileName], existsSync)[0];
  const fromWorkspace = nearest && workspace && relative(workspace, nearest);
  const enclosing =
    fromWorkspace &&
    (isAbsolute(fromWorkspace) || fromWorkspace.split(sep)[0] === '..')
      ? undefined
      : nearest;
  const route = [
    enclosing,
    conditions,
    imports,
    options.allowRead,
    {...options.manifests},
  ];
  if (previous?.current(overlays) && isDeepStrictEqual(previous.route, route))
    return previous;
  const artifacts = new Artifacts(options, overlays, budget);
  const manifests = new Map<string, Manifest>();
  const documentation = new Map<string, ManifestClassDocumentation>();
  const resolutionFiles = new Set<string>();
  const used = new Set<string>();
  if (enclosing) {
    const root = dirname(enclosing);
    const read = artifacts.read(root, enclosing);
    const pkg = read.status === 'read' && json(read.text);
    if (pkg) {
      await add(root, pkg, file.fileName, file.fileName);
      for (const edge of imports) {
        if (edge.moduleSpecifier.startsWith('.') && edge.resolvedFileName) {
          await add(root, pkg, edge.resolvedFileName, edge.resolvedFileName);
        }
      }
    }
  }
  for (const edge of imports) {
    if (
      !edge.packageName &&
      !edge.externalLibrary &&
      !edge.resolutionInputs?.length
    )
      continue;
    for (const path of edge.resolutionInputs ?? []) resolutionFiles.add(path);
    const resolved = entry(artifacts, edge, conditions);
    if (!resolved || !edge.resolvedFileName) continue;
    // A runtime path and its declaration were selected by the same import.
    // A declarations-only export can only use an exact manifest module path.
    await add(
      resolved.root,
      resolved.pkg,
      resolved.runtime ?? edge.resolvedFileName,
      edge.resolvedFileName
    );
  }
  if (
    ![...artifacts.observations.values()].some(
      (observation) => observation.startupManifest
    )
  )
    return;
  artifacts.releaseText();
  return {
    route,
    documentation: [...documentation.values()],
    metadataFiles: artifacts.files(),
    resolutionFiles: [...resolutionFiles],
    current: (overlays) => artifacts.current(overlays),
  };

  async function add(
    root: string,
    pkg: Record<string, unknown>,
    path: string,
    declarationFile: string
  ) {
    const route = JSON.stringify([root, path, declarationFile]);
    if (used.has(route)) return;
    used.add(route);
    if (!manifests.has(root))
      manifests.set(root, await readStartupManifest(artifacts, root, pkg));
    const manifest = manifests.get(root);
    if (
      !manifest ||
      (!manifest.modules.has(path) && !manifest.exports.has(path))
    )
      return;
    for (const [key, names] of selectedClasses(manifest, path)) {
      const owner = split(key);
      if (!owner) continue;
      const description = describe(
        manifest,
        key,
        owner.path === path ? declarationFile : undefined
      );
      if (!description) continue;
      const found = names.length
        ? {
            ...description,
            reexports: names.map((name) => ({module: declarationFile, name})),
          }
        : description;
      const identity = JSON.stringify([root, key]);
      const prior = documentation.get(identity);
      if (!prior || (!prior.declarationFile && found.declarationFile)) {
        documentation.set(identity, found);
      } else if (
        found.declarationFile &&
        found.declarationFile !== prior.declarationFile
      ) {
        // Keep the competing claims separate so neither route authorizes
        // a preliminary answer.
        documentation.set(
          JSON.stringify([root, key, found.declarationFile]),
          found
        );
      } else if (found.reexports?.length) {
        documentation.set(identity, {
          ...prior,
          reexports: [...(prior.reexports ?? []), ...found.reexports],
        });
      }
    }
  }
}

export interface ManifestDocumentationInput {
  readonly route: readonly unknown[];
  readonly documentation: readonly ManifestClassDocumentation[];
  readonly metadataFiles: readonly string[];
  readonly resolutionFiles: readonly string[];
  current(overlays?: ReadonlyMap<string, string>): boolean;
}

function selectedClasses(manifest: NonNullable<Manifest>, path: string) {
  const classes = new Map<string, string[]>();
  for (const key of manifest.exports.get(path) ?? []) classes.set(key, []);
  for (const value of manifest.modules.get(path) ?? []) {
    if (value.kind === 'class' && typeof value.name === 'string')
      classes.set(path + '#' + value.name, []);
  }
  for (const [name, targets] of manifest.aliases.get(path) ?? []) {
    if (targets.size !== 1) continue;
    const [target] = targets;
    const resolved = exportedClass(manifest, target);
    if (!resolved) continue;
    const names = classes.get(resolved) ?? [];
    names.push(name);
    classes.set(resolved, names);
  }
  return classes;
}

function exportedClass(manifest: NonNullable<Manifest>, start: string) {
  const visited = new Set<string>();
  let key = start;
  while (visited.size < 24 && !visited.has(key)) {
    visited.add(key);
    const target = split(key);
    if (!target) return;
    const classes = manifest.modules
      .get(target.path)
      ?.filter(
        (record) => record.kind === 'class' && record.name === target.name
      );
    if (classes?.length) return classes.length === 1 ? key : undefined;
    const aliases = manifest.aliases.get(target.path)?.get(target.name);
    if (aliases?.size !== 1) return;
    [key] = aliases;
  }
  return undefined;
}

function split(key: string) {
  const index = key.lastIndexOf('#');
  return index < 0
    ? undefined
    : {path: key.slice(0, index), name: key.slice(index + 1)};
}

function describe(
  manifest: NonNullable<Manifest>,
  key: string,
  declarationFile?: string
): ManifestClassDocumentation | undefined {
  const origin = split(key);
  if (!origin) return;
  const tags = manifest.registrations.get(key)?.map(({tagName}) => tagName);
  if (!tags?.length) return;
  const names = {
    properties: new Map<string, DocumentedName>(),
    attributes: new Map<string, DocumentedName>(),
    events: new Map<string, DocumentedName>(),
    slots: new Map<string, DocumentedName>(),
    cssParts: new Map<string, DocumentedName>(),
    cssProperties: new Map<string, DocumentedName>(),
    cssStates: new Map<string, DocumentedName>(),
  };
  const visited = new Set<string>();
  const chain: {key: string; record: Record<string, unknown>}[] = [];
  let current: string | undefined = key;
  let description: string | undefined;
  while (current && !visited.has(current) && visited.size < 32) {
    const location = split(current);
    const declarations =
      location &&
      manifest.modules
        .get(location.path)
        ?.filter(
          (decl) => decl.kind === 'class' && decl.name === location.name
        );
    if (!location || declarations?.length !== 1) {
      if (current === key) return;
      break;
    }
    const [record] = declarations;
    if (current === key && typeof record.description === 'string')
      description = record.description;
    visited.add(current);
    const declaredBy = {module: location.path, className: location.name};
    const {fields, standalone} = hints(manifest, location.path, location.name);
    for (const {memberName, names: aliases, description} of fields.values()) {
      if (aliases.size === 1) {
        const [name] = aliases;
        add(names.attributes, {
          name,
          field: memberName,
          declaredBy,
          ...(description && {description}),
        });
      }
    }
    append(names.attributes, standalone, declaredBy);
    if (Array.isArray(record.members)) {
      append(
        names.properties,
        record.members.filter(
          (member) =>
            object(member) &&
            member.kind === 'field' &&
            !member.static &&
            !member.readonly &&
            (!member.privacy || member.privacy === 'public')
        ),
        declaredBy
      );
    }
    for (const section of ['slots', 'cssParts', 'cssStates'] as const) {
      append(names[section], record[section], declaredBy);
    }
    chain.push({key: current, record});
    current = classReference(manifest, location.path, record.superclass);
  }
  for (const [index, {key, record}] of chain.entries()) {
    const location = split(key)!;
    for (const section of ['events', 'cssProperties'] as const) {
      const entries = record[section];
      if (!Array.isArray(entries)) continue;
      for (const fact of entries) {
        if (!object(fact)) continue;
        const owner =
          fact.inheritedFrom === undefined
            ? key
            : classReference(manifest, location.path, fact.inheritedFrom);
        if (
          !owner ||
          (fact.inheritedFrom !== undefined &&
            chain.findIndex((entry) => entry.key === owner) <= index)
        )
          continue;
        const declaration = split(owner)!;
        appendName(names[section], fact, {
          module: declaration.path,
          className: declaration.name,
        });
      }
    }
  }
  return {
    module: origin.path,
    manifestFile: manifest.file,
    className: origin.name,
    packageRoot: manifest.root,
    ...(declarationFile && {declarationFile}),
    tags,
    ...(description && {description}),
    properties: [...names.properties.values()],
    attributes: [...names.attributes.values()],
    events: [...names.events.values()],
    slots: [...names.slots.values()],
    cssParts: [...names.cssParts.values()],
    cssProperties: [...names.cssProperties.values()],
    cssStates: [...names.cssStates.values()],
  };
}

function classReference(
  manifest: NonNullable<Manifest>,
  currentModule: string,
  reference: unknown
) {
  if (
    !object(reference) ||
    typeof reference.name !== 'string' ||
    (reference.package !== undefined &&
      reference.package !== manifest.packageName)
  )
    return;
  const module =
    reference.module === undefined
      ? currentModule
      : typeof reference.module === 'string'
        ? local(manifest.root, manifest.root, reference.module)
        : undefined;
  return module && module + '#' + reference.name;
}

function add(target: Map<string, DocumentedName>, fact: DocumentedName) {
  if (!target.has(fact.name)) target.set(fact.name, fact);
}

function append(
  target: Map<string, DocumentedName>,
  values: unknown,
  declaredBy: NonNullable<DocumentedName['declaredBy']>
) {
  if (!Array.isArray(values)) return;
  for (const fact of values) {
    if (object(fact)) appendName(target, fact, declaredBy);
  }
}

function appendName(
  target: Map<string, DocumentedName>,
  fact: Record<string, unknown>,
  declaredBy: NonNullable<DocumentedName['declaredBy']>
) {
  if (typeof fact.name !== 'string') return;
  add(target, {
    name: fact.name,
    declaredBy,
    ...(typeof fact.description === 'string' && {
      description: fact.description,
    }),
  });
}
