import {collectSupplementary} from './program.js';
import {isDeepStrictEqual} from 'node:util';
import {dirname} from 'node:path';
import type {API, RetainedSourceFile} from 'typescript/async';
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
import {syntax, type ModuleSyntax} from './syntax.js';
import {entry} from './resolution.js';
import type {MemberConfiguration, MetadataOptions} from '../contracts.js';

interface Runtime {
  path?: string;
  status: 'read' | 'absent' | 'blocked';
  info?: ModuleSyntax;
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
}

/** One scope of resolved declarations. Only serializable metadata outlives the syntax leases. */
export class Recovery {
  readonly artifacts: Artifacts;
  readonly owners = new Map<string, Owner>();
  readonly origins = new WeakMap<
    MemberConfiguration | ConfigurationWrite,
    string
  >();

  private readonly api: API<boolean>;
  private readonly graph: ModuleGraph;
  private readonly conditions: readonly string[];
  private ready?: Promise<void>;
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

  validate() {
    if (!this.artifacts.current())
      throw new DOMException(
        'Dependency metadata changed during discovery.',
        'AbortError'
      );
  }
  async supplement(
    files: readonly SourceFile[],
    fragments: Map<string, MutableFragment>,
    strategies: readonly FrameworkStrategy[]
  ) {
    this.ready ??= this.scan(files, strategies);
    await this.ready;
    for (const [id, {fragment}] of this.owners) {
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
    files: readonly SourceFile[],
    strategies: readonly FrameworkStrategy[]
  ) {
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
    const manifests = new Map<string, Manifest>();
    const seen = new Set<string>();
    const conditions = this.conditions;
    const blocked: Runtime = {status: 'blocked'};
    const missing: Runtime = {status: 'absent'};

    async function load(
      root: string,
      path: string | undefined
    ): Promise<Runtime> {
      if (!path || !/\.[cm]?js$/.test(path)) return blocked;
      const prior = runtime.get(path);
      if (prior) return prior;
      const read = store.read(root, path);
      if (read.status === 'blocked' && read.invalidPath) return blocked;
      let result: Runtime = {path, status: read.status};
      if (read.status === 'read') {
        const canonical = runtime.get(read.file);
        if (canonical) {
          if (canonical.info) implementations.set(path, read.text);
          return {...canonical, path};
        }
        try {
          store.options.observe?.('parses');
          const lease = await api.createSourceFile(read.file, read.text);
          leases.push(lease);
          const file = lease.sourceFile;
          if (!(file.flags & NodeFlags.ThisNodeOrAnySubNodesHasError))
            implementations.set(path, read.text);
          result =
            file.flags & NodeFlags.ThisNodeOrAnySubNodesHasError
              ? {path, status: 'blocked'}
              : {path, status: 'read', info: syntax(file)};
        } catch {
          result = {path, status: 'blocked'};
        }
      }
      if (read.status === 'read') runtime.set(read.file, result);
      runtime.set(path, result);
      return result;
    }
    function declared(file: string) {
      const source = declarations.get(file);
      if (!source) return;
      const info = cache.get(file) ?? syntax(source);
      cache.set(file, info);
      return info;
    }
    async function follow(root: string, js: Runtime, from: string | undefined) {
      if (!js.info) return js.status === 'absent' ? missing : blocked;
      if (!js.path || !from?.startsWith('.')) return blocked;
      const next = await load(root, local(root, dirname(js.path), from));
      return next.status === 'absent'
        ? {...next, status: 'blocked' as const}
        : next;
    }
    async function visit(
      root: string,
      file: string,
      js: Runtime,
      depth: number,
      only?: string,
      localBase = false
    ): Promise<void> {
      if (depth > 24 || seen.size >= 512) return;
      const key = JSON.stringify([file, js.path, js.status, only, localBase]);
      if (seen.has(key)) return;
      seen.add(key);
      const dts = declared(file);
      if (!dts) return;
      const dependency = (specifier: string) =>
        graph
          .get(file)
          ?.dependencies.find((e) => e.moduleSpecifier === specifier)
          ?.resolvedFileName;
      const exports =
        localBase && only
          ? new Map([[only, {name: only, from: undefined}]])
          : dts.exports;
      for (const [exported, ref] of exports) {
        if (only && only !== exported) continue;
        const target = localBase ? ref : js.info?.exports.get(exported);
        if (ref.from) {
          const next = dependency(ref.from);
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
              target?.name === ref.name ? target.from : undefined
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
        let ambiguous = js.status === 'blocked' && !js.path;
        if (base && dts.unsafe.has(base)) ambiguous = true;
        if (base && dts.bases.has(base) && !dts.classes.has(base)) {
          parent = dts.bases.get(base);
          runtimeParent = runtimeParent && js.info?.bases.get(runtimeParent);
        }
        const imp = parent ? dts.imports.get(parent) : undefined;
        const actual = runtimeParent
          ? js.info?.imports.get(runtimeParent)
          : undefined;
        if (
          imp?.from?.startsWith('.') &&
          js.info &&
          (!actual || actual.name !== imp.name || !actual.from?.startsWith('.'))
        )
          ambiguous = true;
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
        } else if (
          imp?.from?.startsWith('.') &&
          local(root, dirname(file), imp.from)
        ) {
          const next = dependency(imp.from);
          if (next) {
            const baseRuntime = await follow(
              root,
              js,
              cls && !ambiguous && actual?.name === imp.name
                ? actual.from
                : undefined
            );
            await visit(root, next, baseRuntime, depth + 1, imp.name);
          }
        } else if (imp?.from && !imp.from.startsWith('.') && !ambiguous) {
          if (
            actual &&
            (actual.from !== imp.from || actual.name !== imp.name)
          ) {
            ambiguous = true;
          } else {
            const edges = graph.get(file)?.dependencies ?? [];
            const candidates = edges.filter(
              (e) => e.moduleSpecifier === imp.from
            );
            const edge =
              candidates.length > 1
                ? edges[
                    getModuleSpecifiers(declarations.get(file)!).findIndex(
                      (s) => s.node.pos === imp.position
                    )
                  ]
                : candidates[0];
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
        seen.size >= 512 ||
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
        const facts = await collectSupplementary(
          api,
          implementations,
          strategies
        );
        for (const owner of owners.values()) {
          if (owner.status !== 'read') continue;
          const declaration = owner.fragment.declaration;
          const fragment = facts.get(owner.path + '#' + declaration.exportName);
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
