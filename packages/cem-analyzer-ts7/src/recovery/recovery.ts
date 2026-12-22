import {countWork} from '../work.js';
import {graphUpdate} from '../graph/observed.js';
import {lookup} from '../graph/lookup.js';
import {collectSupplementary} from './program.js';
import {isDeepStrictEqual} from 'node:util';
import {dirname} from 'node:path';
import {mixinInput, mixinExports} from './mixin.js';
import type {API, Checker, RetainedSourceFile} from 'typescript/async';
import {NodeFlags, type SourceFile} from 'typescript/ast';
import {
  getImplementationFileName,
  getModuleSpecifiers,
  type ModuleGraph,
  type ModuleDependency,
} from '../graph/module-graph.js';
import {
  createFragment,
  declarationEvidence,
  mergeFragment,
  type MutableFragment,
  type ConfigurationWrite,
  type FrameworkStrategy,
} from '../strategies/abstract.js';
import {Artifacts, local} from './artifacts.js';
import {readManifest, hints, type Hint, type Manifest} from './manifest.js';
import {
  exportedClass,
  syntax,
  valueExport,
  type ModuleSyntax,
  type NamedImport,
  type Reference,
} from './syntax.js';
import {entry} from './resolution.js';
import {checkStaticCalls, type StaticOwner} from './static-setup.js';
import type {MemberConfiguration, MetadataOptions} from '../contracts.js';

interface Runtime {
  path?: string;
  status: 'read' | 'absent' | 'blocked';
  info?: ModuleSyntax;
}

interface BaseRoute {
  file: string;
  js: Runtime;
  depth: number;
}

export interface Owner {
  root: string;
  ambiguous?: boolean;
  fragment: MutableFragment;
  status: Runtime['status'];
  hints: Map<string, Hint>;
  standalone?: ReturnType<typeof hints>['standalone'];
  manifestFile?: string;
  path: string;
  /** Established by matching the declaration and implementation export routes. */
  runtimeClass?: string;
}

/** One scope of resolved declarations. Only serializable metadata outlives the syntax leases. */
export class Recovery {
  readonly artifacts: Artifacts;
  readonly owners = new Map<string, Owner>();
  private readonly visitedDeclarations = new Set<string>();
  // Both successful and negative mixin decisions depend on the consumer's
  // type environment. Keep file keys, never symbols from a retired checker.
  private readonly checkerSources = new Set<string>();
  readonly origins = new WeakMap<
    MemberConfiguration | ConfigurationWrite,
    string
  >();

  private readonly api: API<boolean>;
  private readonly graph: ModuleGraph;
  private readonly conditions: readonly string[];
  private ready?: Promise<void>;
  private strategies: readonly FrameworkStrategy[] = [];
  private readonly byFile = new Map<string, string[]>();
  constructor(
    api: API<boolean>,
    graph: ModuleGraph,
    options: MetadataOptions,
    overlays: ReadonlyMap<string, string>,
    conditions: readonly string[]
  ) {
    this.api = api;
    this.graph = graph;
    this.conditions = conditions;
    this.artifacts = new Artifacts(options, overlays);
  }

  dependsOnChecker(files?: ReadonlySet<string>) {
    return files
      ? !this.checkerSources.isDisjointFrom(files)
      : !!this.checkerSources.size;
  }

  /** A fresh proof can change inherited bindings without changing any artifact. */
  retainsProof(next: Recovery) {
    return this === next || !this.dependsOnChecker();
  }

  /** Reuse recovery through local routing changes only if the roots of
   * package traversal and the declaration graph are still identical. */
  samePackages(graph: ModuleGraph, previous: ModuleGraph) {
    if (!this.ready) return false;
    const visited = this.visitedDeclarations;
    const update = graphUpdate(previous, graph);
    const isEntry = (edge: ModuleDependency) =>
      !!edge.resolutionInputs?.length &&
      !!edge.resolvedFileName &&
      !edge.implementationFileName &&
      !edge.moduleSpecifier.startsWith('.') &&
      !this.strategies.some((strategy) =>
        strategy.isFrameworkModule?.(edge.moduleSpecifier)
      );
    // Usage affects reverse bindings, but it does not change installed
    // JavaScript, the package entry or the declaration it describes.
    function packageEdge(edge: ModuleDependency) {
      if (!edge.sideEffectOnly) return edge;
      const result = {...edge};
      delete result.sideEffectOnly;
      return result;
    }
    if (update) {
      // Only a changed declaration or a change in package entry points,
      // including their relative order, can affect the recovery traversal.
      const before = lookup(previous).modules;
      const after = lookup(graph).modules;
      const affected = new Set([...update.sources, ...update.moved]);
      const changed = [...affected].some((file) => {
        const old = before.get(file)?.dependencies;
        const current = after.get(file)?.dependencies;
        if (/\.d\.[cm]?ts$/i.test(file))
          return visited.has(file) && old !== current;
        const left = old?.filter(isEntry).map(packageEdge) ?? [];
        const right = current?.filter(isEntry).map(packageEdge) ?? [];
        return (
          (update.moved.has(file) && !!right.length) ||
          !isDeepStrictEqual(left, right)
        );
      });
      if (!changed) return true;
    }
    function inputs(graph: ModuleGraph) {
      countWork('packageModules', graph.modules.length);
      const entries = new Map<string, ModuleDependency>();
      const declarations = new Map<string, readonly ModuleDependency[]>();
      for (const module of graph.modules) {
        if (/\.d\.[cm]?ts$/i.test(module.fileName)) {
          if (visited.has(module.fileName))
            declarations.set(module.fileName, module.dependencies);
        } else {
          for (const edge of module.dependencies) {
            if (isEntry(edge)) {
              const key = JSON.stringify([
                edge.resolvedFileName,
                edge.moduleSpecifier,
                edge.resolutionMode,
              ]);
              if (!entries.has(key)) entries.set(key, packageEdge(edge));
            }
          }
        }
      }
      return {declarations, entries: [...entries.values()]};
    }
    return isDeepStrictEqual(inputs(graph), inputs(this.graph));
  }

  compatible(
    graph: ModuleGraph,
    changed: readonly string[],
    overlays: ReadonlyMap<string, string>
  ) {
    if (
      !this.ready ||
      changed.some((file) => /\.d\.[cm]?ts$/.test(file)) ||
      !this.artifacts.current(overlays)
    )
      return false;
    return (
      graph.modules.length === this.graph.modules.length &&
      graph.modules.every((m, i) => {
        const previous = this.graph.modules[i];
        return (
          m.fileName === previous.fileName &&
          (m.dependencies === previous.dependencies ||
            isDeepStrictEqual(m.dependencies, previous.dependencies))
        );
      })
    );
  }

  validate(overlays?: ReadonlyMap<string, string>, changed?: () => void) {
    if (this.artifacts.current(overlays)) return;
    changed?.();
    throw new DOMException(
      'Dependency metadata changed during discovery.',
      'AbortError'
    );
  }
  async supplement(
    checker: Checker,
    files: readonly SourceFile[],
    fragments: Map<string, MutableFragment>,
    strategies: readonly FrameworkStrategy[],
    selected?: ReadonlySet<string>
  ) {
    this.ready ??= this.scan(checker, files, strategies).then(() => {
      for (const [id, {fragment}] of this.owners) {
        const {fileName} = fragment.declaration;
        const ids = this.byFile.get(fileName) ?? [];
        ids.push(id);
        this.byFile.set(fileName, ids);
      }
    });
    await this.ready;
    const ids = selected
      ? [...selected].flatMap((file) => this.byFile.get(file) ?? [])
      : this.owners.keys();
    for (const id of ids) {
      const {fragment} = this.owners.get(id)!;
      for (const write of fragment.configurationWrites ?? []) {
        this.origins.set(
          write.kind === 'member' ? write.configuration : write,
          id
        );
      }
      const target = fragments.get(id) ?? createFragment(fragment.declaration);
      const registrations = fragment.registrations.filter(
        (r) => r.strategy !== 'manifest' || !target.registrations.length
      );
      mergeFragment(target, {...fragment, registrations});
      fragments.set(id, target);
    }
  }
  private async scan(
    checker: Checker,
    files: readonly SourceFile[],
    strategies: readonly FrameworkStrategy[]
  ) {
    this.strategies = strategies;
    const declarations = new Map<string, SourceFile>(
      files.filter((f) => f.isDeclarationFile).map((f) => [f.fileName, f])
    );
    if (!declarations.size) return;
    const graph = new Map(this.graph.modules.map((m) => [m.fileName, m]));
    const cache = new Map<string, ModuleSyntax>();
    const runtime = new Map<string, Runtime>();
    const implementations = new Map<string, string>();
    const leases: RetainedSourceFile[] = [];
    const store = this.artifacts;
    const api = this.api;
    const owners = this.owners;
    const unverified = new Map<string, Owner>();
    const verifiedBases = new Map<string, string>();
    const staticOwners = new Map<string, StaticOwner>();
    const manifests = new Map<string, Manifest>();
    // One barrel may expose many names from the same few files. Bound
    // distinct modules and named follow-ups separately from IO and bytes.
    const visitedFiles = new Set<string>();
    const seen = new Set<string>();
    const exhausted = (file: string) =>
      seen.size >= 4096 ||
      (visitedFiles.size >= 512 && !visitedFiles.has(file));
    const conditions = this.conditions;
    const blocked: Runtime = {status: 'blocked'};
    const missing: Runtime = {status: 'absent'};

    async function load(
      root: string,
      path: string | undefined,
      role: 'implementation' | 'evidence' = 'implementation'
    ): Promise<Runtime> {
      if (!path || !/\.[cm]?js$/.test(path)) return blocked;
      const read = store.read(root, path);
      if (read.status !== 'read') {
        return read.invalidPath ? blocked : {path, status: read.status};
      }

      let result = runtime.get(read.file);
      if (!result) {
        try {
          store.options.observe?.('parses');
          countWork('dependencyParses');
          const lease = await api.createSourceFile(read.file, read.text);
          leases.push(lease);
          const file = lease.sourceFile;
          result =
            file.flags & NodeFlags.ThisNodeOrAnySubNodesHasError
              ? {path, status: 'blocked'}
              : {path, status: 'read', info: syntax(file, strategies)};
        } catch {
          result = {path, status: 'blocked'};
        }
        runtime.set(read.file, result);
      }

      // An elided barrel can corroborate an export without making its
      // other imports or registrations part of the installed runtime.
      if (role === 'implementation' && result.info) {
        implementations.set(path, read.text);
      }
      return result.path === path ? result : {...result, path};
    }
    const visited = this.visitedDeclarations;
    function declared(file: string) {
      visited.add(file);
      const source = declarations.get(file);
      if (!source) return;
      const info = cache.get(file) ?? syntax(source, strategies);
      cache.set(file, info);
      return info;
    }

    // Two uses of one specifier can select different package conditions.
    // Use the declaring import or re-export, not the first matching spelling.
    function declarationEdge(file: string, ref: Reference) {
      const edges = graph.get(file)?.dependencies;
      if (!edges || !ref.from) {
        return;
      }
      const matches = edges.filter((edge) => edge.moduleSpecifier === ref.from);
      if (matches.length < 2) {
        return matches[0];
      }
      const source = declarations.get(file);
      if (!source || ref.position === undefined) {
        return;
      }
      const index = getModuleSpecifiers(source).findIndex(
        (specifier) => specifier.node.pos === ref.position
      );
      const edge = edges[index];
      return edge?.moduleSpecifier === ref.from ? edge : undefined;
    }

    const signatureFor = mixinExports(checker, (file, specifier, name) => {
      this.checkerSources.add(file);
      const edges = graph
        .get(file)
        ?.dependencies.filter((e) => e.moduleSpecifier === specifier);
      const target = edges?.[0]?.resolvedFileName;
      if (
        !edges ||
        !target ||
        edges.some(
          (e) =>
            e.resolvedFileName !== target ||
            e.resolutionMode !== edges[0]!.resolutionMode
        )
      )
        return;
      const key = JSON.stringify(['mixin', target, name]);
      if (!seen.has(key)) {
        if (exhausted(target)) return;
        visitedFiles.add(target);
        seen.add(key);
      }
      visited.add(target);
      this.checkerSources.add(target);
      return declarations.get(target);
    });
    async function follow(root: string, js: Runtime, from: string | undefined) {
      if (!js.info) return js.status === 'absent' ? missing : blocked;
      if (!js.path || !from?.startsWith('.')) return blocked;
      const next = await load(root, local(root, dirname(js.path), from));
      return next.status === 'absent'
        ? {...next, status: 'blocked' as const}
        : next;
    }

    async function flattenedBase(
      root: string,
      source: BaseRoute,
      barrelFile: string,
      imported: NamedImport,
      route: string,
      directHeritage: boolean
    ): Promise<BaseRoute | undefined> {
      const {file, js, depth} = source;
      const {from, name} = imported;
      const loaded = js.info?.sideEffects.includes(from);
      if (!js.path || (!loaded && !directHeritage)) {
        return;
      }

      if (depth >= 24 || exhausted(barrelFile)) {
        return;
      }
      visitedFiles.add(barrelFile);
      const declaration = valueExport(declared(barrelFile), name);
      const target = local(root, dirname(js.path), route);
      if (
        !target ||
        !declaration?.from?.startsWith('.') ||
        declaration.name !== name
      ) {
        return;
      }

      const barrel = await load(
        root,
        local(root, dirname(js.path), from),
        loaded ? 'implementation' : 'evidence'
      );
      const exported = valueExport(barrel.info, name);
      if (
        !barrel.path ||
        exported?.name !== name ||
        exported.from !== declaration.from ||
        local(root, dirname(barrel.path), exported.from) !== target
      ) {
        return;
      }
      // Check the export reached by the declaration and by the runtime.
      const leaf = declarationEdge(barrelFile, declaration)?.resolvedFileName;
      if (
        !leaf ||
        depth + 2 > 24 ||
        exhausted(leaf) ||
        getImplementationFileName(barrelFile) !==
          local(root, dirname(file), from) ||
        getImplementationFileName(leaf) !==
          local(root, dirname(barrelFile), declaration.from)
      ) {
        return;
      }
      const owner = exportedClass(declared(leaf), name);
      if (!owner) {
        return;
      }

      const implementation = await load(root, target);
      if (exportedClass(implementation.info, name) !== owner) {
        return;
      }
      if (loaded) {
        // A real side-effect import can bring more registered owners into scope.
        return {file: barrelFile, js: barrel, depth: depth + 1};
      }
      return {file: leaf, js: implementation, depth: depth + 2};
    }

    async function visit(
      root: string,
      file: string,
      js: Runtime,
      depth: number,
      only?: string,
      localBase = false
    ): Promise<void> {
      if (depth > 24 || exhausted(file)) return;
      const key = JSON.stringify([file, js.path, js.status, only, localBase]);
      if (seen.has(key)) return;
      seen.add(key);
      visitedFiles.add(file);
      const dts = declared(file);
      if (!dts) return;
      const dependency = (specifier: string) =>
        graph
          .get(file)
          ?.dependencies.find((e) => e.moduleSpecifier === specifier)
          ?.resolvedFileName;
      const selected =
        only &&
        (localBase ? {name: only, from: undefined} : dts.exports.get(only));
      const exports = only
        ? selected
          ? [[only, selected] as const]
          : []
        : dts.exports;
      for (const [exported, ref] of exports) {
        const target = localBase ? ref : js.info?.exports.get(exported);
        if (ref.from) {
          const next = declarationEdge(file, ref)?.resolvedFileName;
          if (
            !next ||
            !ref.from.startsWith('.') ||
            !local(root, dirname(file), ref.from)
          )
            continue;
          await visit(
            root,
            next,
            await follow(
              root,
              js,
              target?.name === ref.name && target.from === ref.from
                ? target.from
                : undefined
            ),
            depth + 1,
            ref.name
          );
          continue;
        }
        const klass = dts.classes.get(ref.name);
        if (!klass || !klass.heritageClauses) continue;
        const evidence = declarationEvidence(klass);
        const valid =
          target &&
          !target.from &&
          target.name === ref.name &&
          !js.info?.unsafe.has(target.name) &&
          !js.info?.unsafe.has(exported);
        const cls = valid && js.info?.classes.get(target.name);
        const base = dts.bases.get(ref.name);
        let parent = base;
        let runtimeParent = js.info?.bases.get(ref.name);
        let mixinBase: string | undefined;
        let ambiguous = js.status === 'blocked' && !js.path;
        if (base && dts.unsafe.has(base)) ambiguous = true;
        if (base && dts.bases.has(base) && !dts.classes.has(base)) {
          parent = dts.bases.get(base);
          const intersection = dts.intersections.get(base);
          if (runtimeParent) runtimeParent = js.info?.bases.get(runtimeParent);
          else if (cls && js.info && intersection) {
            mixinBase = await mixinInput(
              checker,
              intersection,
              cls,
              js.info,
              signatureFor
            );
            runtimeParent = mixinBase;
          }
          if (js.info && !runtimeParent) ambiguous = true;
        }
        const imp = parent ? dts.imports.get(parent) : undefined;
        const actual = runtimeParent
          ? js.info?.imports.get(runtimeParent)
          : undefined;
        // Ambient heritage can use an import type. Only the installed
        // implementation must import a value to extend it.
        if (
          imp?.from.startsWith('.') &&
          js.info &&
          (!actual ||
            actual.typeOnly ||
            actual.name !== imp.name ||
            !actual.from.startsWith('.') ||
            !runtimeParent ||
            js.info.unsafe.has(runtimeParent))
        ) {
          ambiguous = true;
        }
        // Establish the declaring base before interpreting a subclass static map.
        // An unregistered base need not be exported from its own module.
        if (parent && dts.classes.has(parent)) {
          if (js.info && parent !== runtimeParent) ambiguous = true;
          await visit(
            root,
            file,
            ambiguous ? blocked : js,
            depth + 1,
            parent,
            true
          );
        } else if (imp?.from.startsWith('.')) {
          const next = local(root, dirname(file), imp.from)
            ? declarationEdge(file, imp)?.resolvedFileName
            : undefined;
          const route = cls && !ambiguous ? actual?.from : undefined;
          let target: BaseRoute | undefined;
          if (route && route !== imp.from) {
            if (next) {
              target = await flattenedBase(
                root,
                {file, js, depth},
                next,
                imp,
                route,
                parent === base
              );
            }
            if (!target) {
              ambiguous = true;
            }
          }
          if (next) {
            target ??= {
              file: next,
              js: await follow(root, js, ambiguous ? undefined : route),
              depth: depth + 1,
            };
            await visit(root, target.file, target.js, target.depth, imp.name);
          }
        } else if (imp?.from && !imp.from.startsWith('.') && !ambiguous) {
          if (
            actual &&
            (actual.from !== imp.from || actual.name !== imp.name)
          ) {
            ambiguous = true;
          } else {
            const edge = declarationEdge(file, imp);
            if (edge) await visitPackage(edge, depth + 1, imp.name);
          }
        }
        // Keep a gap only if no other entry independently reaches this owner.
        if (js.status === 'blocked' && !js.path) {
          unverified.set(evidence.id, {
            root,
            fragment: createFragment(evidence),
            ambiguous: true,
            status: 'blocked',
            path: getImplementationFileName(file)!,
            hints: new Map(),
          });
          continue;
        }
        const matched = cls && !ambiguous && js.info;
        const fragment = createFragment(evidence);
        const path = js.path ?? getImplementationFileName(file)!;
        if (matched && cls) {
          const key = path + '#' + ref.name;
          if (mixinBase) verifiedBases.set(key, mixinBase);
          staticOwners.set(key, {
            node: cls,
            setup: matched.setup.get(ref.name),
          });
        }
        const manifest = manifests.get(root);
        const {fields, standalone, registrations} = hints(
          manifest,
          path,
          ref.name
        );
        if (!localBase && js.status === 'absent')
          fragment.registrations.push(...registrations);
        const previous = owners.get(evidence.id);
        if (previous && (previous.path !== path || previous.root !== root)) {
          owners.set(evidence.id, {
            root,
            fragment: createFragment(evidence),
            ambiguous: true,
            status: 'blocked',
            path,
            hints: fields,
          });
        } else if (
          !previous ||
          (previous.status === 'absent' && !previous.ambiguous && js.path)
        ) {
          owners.set(evidence.id, {
            root,
            ambiguous,
            ...(manifest && js.status === 'absent'
              ? {standalone, manifestFile: manifest.file}
              : {}),
            fragment,
            ...(matched && {runtimeClass: ref.name}),
            status: matched
              ? 'read'
              : js.status === 'absent'
                ? 'absent'
                : 'blocked',
            path,
            hints: fields,
          });
        }
      }
      if (localBase) return;
      for (const from of js.info?.sideEffects ?? []) {
        if (from.startsWith('.') && !dts.sideEffects.includes(from))
          await follow(root, js, from);
      }
      for (const from of dts.sideEffects) {
        const next = dependency(from);
        if (!from.startsWith('.') || !local(root, dirname(file), from))
          continue;
        if (!next) {
          if (js.info?.sideEffects.includes(from)) await follow(root, js, from);
          continue;
        }
        await visit(
          root,
          next,
          await follow(
            root,
            js,
            js.info?.sideEffects.includes(from) ? from : undefined
          ),
          depth + 1
        );
      }
      for (const from of dts.stars) {
        const next = dependency(from);
        if (!next || !from.startsWith('.') || !local(root, dirname(file), from))
          continue;
        const runtimeFrom = js.info?.stars.includes(from) ? from : undefined;
        await visit(
          root,
          next,
          await follow(root, js, runtimeFrom),
          depth + 1,
          only
        );
      }
    }
    async function visitPackage(
      edge: ModuleDependency,
      depth: number,
      only?: string
    ) {
      const file = edge.resolvedFileName;
      if (
        !file ||
        !declarations.has(file) ||
        edge.implementationFileName ||
        !edge.resolutionInputs?.length ||
        edge.moduleSpecifier.startsWith('.') ||
        depth > 24 ||
        exhausted(file) ||
        strategies.some((strategy) =>
          strategy.isFrameworkModule?.(edge.moduleSpecifier)
        )
      )
        return;
      const info = declared(file);
      if (
        !info ||
        (!info.sideEffects.some((s) => s.startsWith('.')) &&
          !info.stars.some((s) => s.startsWith('.')) &&
          ![...info.exports.values()].some(
            (e) =>
              e.from?.startsWith('.') ||
              info.classes.get(e.name)?.heritageClauses
          ))
      )
        return;
      const resolved = entry(store, edge, conditions);
      if (!resolved) return;
      const {root, pkg} = resolved;
      if (!manifests.has(root))
        manifests.set(root, readManifest(store, root, pkg));
      const js = resolved.absent ? missing : await load(root, resolved.runtime);
      await visit(root, file, js, depth, only);
    }

    try {
      const processed = new Set<string>();
      for (const module of this.graph.modules) {
        if (declarations.has(module.fileName)) continue;
        for (const edge of module.dependencies) {
          if (
            !edge.resolutionInputs?.length ||
            edge.moduleSpecifier.startsWith('.')
          )
            continue;
          const key = JSON.stringify([
            edge.resolvedFileName,
            edge.moduleSpecifier,
            edge.resolutionMode,
          ]);
          if (processed.has(key)) continue;
          processed.add(key);
          await visitPackage(edge, 0);
        }
      }
      for (const [id, owner] of unverified) {
        if (!owners.has(id)) owners.set(id, owner);
      }
      if ([...owners.values()].some((owner) => owner.status === 'read')) {
        const rejected = new Set<string>();
        const incomplete = new Set<string>();
        const facts = await collectSupplementary(
          api,
          implementations,
          strategies,
          {
            verifiedBases,
            verifyHeritage(ancestors) {
              checkStaticCalls(staticOwners, ancestors, strategies, rejected);
            },
            canInheritSupplement(id) {
              // A missing decorator fact does not disprove the class's
              // verified heritage or a child's independent property map.
              return staticOwners.has(id) && !rejected.has(id);
            },
            rejectSupplement(id, reason) {
              (reason === 'identity' ? rejected : incomplete).add(id);
            },
            readSupplement(file, specifier) {
              const origin = store.observations.get(file);
              if (
                origin?.supplement?.result.status !== 'read' ||
                !/^\.\.?\//.test(specifier)
              )
                return;
              const {
                root,
                supplement: {
                  result: {file: canonical},
                },
              } = origin;
              if (dirname(canonical) !== dirname(file)) return;
              const path = local(root, dirname(canonical), specifier);
              if (!path || !/\.[cm]?js$/.test(path)) return;
              const result = store.read(root, path);
              return result.status === 'read' ? result.text : undefined;
            },
          }
        );
        for (const owner of owners.values()) {
          if (owner.status !== 'read') continue;
          const declaration = owner.fragment.declaration;
          const id = owner.path + '#' + declaration.exportName;
          if (rejected.has(id)) {
            owner.status = 'blocked';
            owner.ambiguous = true;
            continue;
          }
          if (incomplete.has(id)) owner.status = 'blocked';
          const fragment = facts.get(id);
          if (!fragment) continue;
          mergeFragment(owner.fragment, {
            ...fragment,
            declaration,
            members: [],
            events: [],
          });
        }
      }
    } finally {
      store.releaseText();
      await Promise.all(leases.map((l) => l.dispose()));
    }
  }
}
