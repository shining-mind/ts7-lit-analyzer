import {isDeepStrictEqual} from 'node:util';
import type {ComponentRegistry} from '../registry/component-registry.js';
import {
  type ConsumerExports,
  applyConsumerExports,
  collectConsumerProvenance,
} from '../discovery/discovery.js';
import type {SourceFile} from 'typescript/ast';
import {mapInBatches} from '../batches.js';
import {lookup} from '../graph/lookup.js';
import type {ModuleGraph} from '../graph/module-graph.js';
import {RegistrationIndex} from '../registry/registration-index.js';
import {FragmentIndex} from '../registry/fragments.js';
import type {Relocation} from '../registry/relocation.js';
import {SourceEffects} from './source-effects.js';
import {FrameworkBindings} from '../strategies/bindings.js';
import {
  collectFrameworkMetadata,
  type FrameworkStrategyContext,
} from '../strategies/index.js';
import {decision, readProgramSource} from '../work.js';
import type {DiscoverySnapshot} from './snapshot-factory.js';

import type {RegistrationSite} from '../strategies/abstract.js';

// A named binding from a barrel can change targets without changing
// the registered class. Only an unchanged direct path is a witness.
function directImports(graph: ModuleGraph) {
  const modules = lookup(graph).modules;
  const byImporter = new Map<string, Map<string, string | undefined>>();
  return (from: string, specifier: string) => {
    let imports = byImporter.get(from);
    if (!imports) {
      imports = new Map();
      for (const edge of modules.get(from)?.dependencies ?? []) {
        const key = edge.moduleSpecifier;
        imports.set(
          key,
          imports.has(key) && imports.get(key) !== edge.resolvedFileName
            ? undefined
            : edge.resolvedFileName
        );
      }
      byImporter.set(from, imports);
    }
    return imports.get(specifier);
  };
}

/** Record both directions separately. Reading a common writer for one class
 * does not by itself invalidate all other classes registered there. */
export class Contributions {
  readonly bindings: FrameworkBindings;
  readonly effects: SourceEffects;
  private readonly targets: Map<string, Map<string, RegistrationSite[] | null>>;
  private readonly writers: Map<string, Set<string>>;

  constructor(previous?: Contributions, replace?: ReadonlySet<string>) {
    this.effects =
      previous && !replace
        ? previous.effects
        : new SourceEffects(previous?.effects, replace);
    this.targets = new Map(previous?.targets);
    this.writers = new Map(previous?.writers);
    if (previous && replace) {
      this.bindings = previous.bindings.excluding(replace);
      for (const from of replace) {
        for (const target of this.targets.get(from)?.keys() ?? []) {
          const incoming = new Set(this.writers.get(target));
          incoming.delete(from);
          if (incoming.size) this.writers.set(target, incoming);
          else this.writers.delete(target);
        }
        this.targets.delete(from);
      }
    } else {
      this.bindings = previous?.bindings ?? new FrameworkBindings();
    }
  }

  readonly registrationTarget = (
    owner: string,
    from: string,
    registration?: RegistrationSite
  ) => {
    if (owner === from) return;
    const outgoing =
      this.targets.get(from) ?? new Map<string, RegistrationSite[] | null>();
    const existing = outgoing.get(owner);
    if (existing === undefined) {
      const incoming = new Set(this.writers.get(owner));
      incoming.add(from);
      this.writers.set(owner, incoming);
    }
    const rows = existing === null || !registration ? null : (existing ?? []);
    if (rows && registration) rows.push(registration);
    outgoing.set(owner, rows);
    this.targets.set(from, outgoing);
  };

  previousSite(owner: string, from: string, specifier: string, name: string) {
    return this.targets
      .get(from)
      ?.get(owner)
      ?.find(
        (site) =>
          site.binding?.specifier === specifier && site.binding.name === name
      );
  }

  // Pairing declarations with JavaScript can introduce an additional owner.
  pair(owner: string, from: string) {
    if (!this.targets.get(from)?.has(owner))
      this.registrationTarget(owner, from);
  }

  includeWriters(files: Set<string>) {
    for (const file of files)
      for (const from of this.writers.get(file) ?? []) files.add(from);
  }

  changedTargets(previous: Contributions, selected: ReadonlySet<string>) {
    const changed = new Set<string>();
    const inherited = new Set<string>();
    for (const from of selected) {
      const before = previous.targets.get(from);
      const after = this.targets.get(from);
      if (!before && !after) continue;
      for (const file of new Set([
        ...(before?.keys() ?? []),
        ...(after?.keys() ?? []),
      ])) {
        const prior = before?.get(file);
        // Unknown (e.g. configuration) writes always require the target.
        const current = after?.get(file);
        if (!prior || !isDeepStrictEqual(prior, current)) changed.add(file);
        if (prior === null || current === null) inherited.add(file);
      }
    }
    return {changed, inherited};
  }

  // Registration order resolves duplicate tags on a single declaration
  // as well as duplicate declarations of a single tag. Include local sites.
  reordered(
    before: ReadonlyMap<string, number>,
    after: ReadonlyMap<string, number>
  ) {
    const changed = new Set<string>();
    if (before === after) return changed;
    for (const [owner, writers] of this.writers) {
      const sites = [owner, ...writers].sort(
        (a, b) => before.get(a)! - before.get(b)!
      );
      if (
        sites.some(
          (site, i) => i > 0 && after.get(sites[i - 1])! > after.get(site)!
        )
      )
        changed.add(owner);
    }
    return changed;
  }

  relocate(files: Iterable<string>, relocation: Relocation) {
    let next: Contributions | undefined;
    for (const file of files) {
      const current = this.targets.get(file);
      if (!current) continue;
      const moved = new Map(current);
      for (const [owner, sites] of current) {
        if (sites)
          moved.set(
            owner,
            sites.map((site) => ({
              ...site,
              evidence: relocation.shifted(site.evidence),
            }))
          );
      }
      next ??= new Contributions(this);
      next.targets.set(file, moved);
    }
    return next ?? this;
  }

  /** For offset movement only declarations reached by the changed sites move. */
  expand(files: Set<string>) {
    for (const file of [...files])
      for (const owner of this.targets.get(file)?.keys() ?? [])
        files.add(owner);
    return files;
  }
}

export function affectedModules(
  before: ModuleGraph,
  after: ModuleGraph,
  changed: Iterable<string>
) {
  const affected = lookup(before).affected(changed);
  if (before !== after) {
    for (const name of lookup(after).affected(affected)) affected.add(name);
  }
  return affected;
}

export async function patchContributions(
  previous: {
    index: RegistrationIndex;
    contributions: Contributions;
    fullFragments?: FragmentIndex | undefined;
    references: DiscoverySnapshot['references'];
  },
  state: DiscoverySnapshot,
  affected: Set<string>,
  priorGraph: ModuleGraph,
  freshRecovery: () => DiscoverySnapshot['recovery']
) {
  const {program, checker} = state.project;
  const graph = state.indexGraph ?? state.graph;
  const {order} = lookup(graph);
  for (const name of previous.contributions.reordered(
    lookup(priorGraph).order,
    order
  ))
    affected.add(name);
  const selected = new Set(affected);
  if (!selected.size && lookup(priorGraph).order === order) {
    return {
      ...previous,
      fullFragments: previous.fullFragments,
      selected,
      mapped: undefined,
    };
  }
  const oldImport = directImports(priorGraph);
  const currentImport = graph === priorGraph ? oldImport : directImports(graph);
  const isIncluded = (name: string) => order.has(name);
  const byOrder = (a: string, b: string) => order.get(a)! - order.get(b)!;

  let broad = false;
  // A new registration may uncover a previously unregistered target.
  // Retry only when the closed set actually grows.
  for (;;) {
    previous.contributions.includeWriters(selected);
    const size = selected.size;
    const names = [...selected].filter(isIncluded).sort(byOrder);
    const files = await mapInBatches(names, 64, (file) =>
      readProgramSource(program, file)
    );
    const contributions = new Contributions(previous.contributions, selected);
    const context: FrameworkStrategyContext = {
      program,
      checker,
      recovery: state.recovery,
      sourceFiles: files.filter((file): file is SourceFile => !!file),
      selectedFiles: selected,
      indexedFiles: order,
      bindings: contributions.bindings,
      registrationTarget: contributions.registrationTarget,
      retainRegistration(binding, evidence) {
        const {fileName: from} = evidence;
        const {specifier, name} = binding;
        const owner = currentImport(from, specifier);
        if (
          !owner ||
          selected.has(owner) ||
          oldImport(from, specifier) !== owner
        )
          return false;
        const site = previous.contributions.previousSite(
          owner,
          from,
          specifier,
          name
        );
        if (!site) return false;
        contributions.registrationTarget(owner, from, {
          id: site.id,
          evidence,
          binding,
        });
        return true;
      },
    };
    contributions.effects.record(context.sourceFiles, priorGraph, graph);
    const priorEffects = previous.contributions.effects;
    const currentEffects = contributions.effects;
    const oldImpact = priorEffects.impact(affected, previous.references);
    const currentImpact = currentEffects.impact(affected, state.references);
    const tags = oldImpact === 'tags' || currentImpact === 'tags';
    const reason =
      (oldImpact !== 'tags' && oldImpact) ||
      (currentImpact !== 'tags' && currentImpact) ||
      (tags &&
        (currentEffects.mappedImpact(graph, state.references) ||
          priorEffects.mappedImpact(priorGraph, previous.references))) ||
      ((state.recovery.dependsOnChecker(affected) ||
        (tags &&
          (state.recovery.dependsOnChecker(
            currentEffects.tagUsers(graph).records
          ) ||
            state.recovery.dependsOnChecker(
              priorEffects.tagUsers(priorGraph).records
            )))) &&
        'checker-dependent-metadata');
    if (!broad && reason) {
      // A general augmentation can introduce previously absent candidates.
      // No source or resolution revalidation is necessary for stable inputs.
      decision(reason);
      if (state.recovery.dependsOnChecker()) {
        state.recovery = freshRecovery();
        context.recovery = state.recovery;
      }
      broad = true;
      for (const file of order.keys()) {
        selected.add(file);
        affected.add(file);
      }
    } else if (!broad && tags) {
      for (const file of contributions.effects.tagUsers(graph).structure) {
        selected.add(file);
      }
    }
    if (selected.size > size) continue;
    const fragments = await collectFrameworkMetadata(
      context,
      undefined,
      previous.fullFragments ? 'full' : 'index'
    );
    for (const fragment of fragments) {
      selected.add(fragment.declaration.fileName);
      for (const evidence of fragment.evidence) {
        if (isIncluded(evidence.fileName)) {
          contributions.pair(fragment.declaration.fileName, evidence.fileName);
        }
      }
    }
    const {changed, inherited} = contributions.changedTargets(
      previous.contributions,
      selected
    );
    // Inherited metadata may be new even when an override left no prior
    // declaration from this base on the derived record.
    for (const owner of changed) selected.add(owner);
    if (inherited.size)
      for (const name of affectedModules(priorGraph, graph, inherited))
        affected.add(name);
    const identities = contributions.bindings.changed(
      previous.contributions.bindings
    );
    if (identities.size) {
      for (const file of lookup(graph).affected(identities)) {
        selected.add(file);
        affected.add(file);
      }
    }
    if (selected.size > size) continue;
    const mapped =
      tags && !broad
        ? contributions.effects.tagUsers(graph).records
        : undefined;
    const patch = new RegistrationIndex();
    await patch.read(context, fragments);
    return {
      selected,
      contributions,
      mapped,
      index: previous.index.replace(selected, patch, order),
      fullFragments:
        previous.fullFragments &&
        new FragmentIndex(fragments, previous.fullFragments, selected),
    };
  }
}

export async function patchAliases(
  aliases: ConsumerExports | undefined,
  graph: ModuleGraph,
  collector: DiscoverySnapshot['collector'],
  index: RegistrationIndex,
  affected: ReadonlySet<string>,
  registry: ComponentRegistry,
  reorder = false
) {
  if (!aliases) return;
  if (!affected.size && !reorder) return aliases;
  const {order, modules} = lookup(graph);
  const updated = [...affected].flatMap((file) => modules.get(file) ?? []);
  updated.sort((a, b) => order.get(a.fileName)! - order.get(b.fileName)!);
  const next = await collectConsumerProvenance(
    [],
    updated,
    collector,
    (id) => index.get(id)?.declaration
  );
  if (!next) return;
  const patch = aliases.replace(affected, next, order, reorder);
  for (const id of patch.changed) {
    const current = registry.getEnriched(id);
    if (!current) continue;
    const copy = {...current};
    delete copy.consumerProvenance;
    applyConsumerExports([copy], patch.aliases);
    if (!isDeepStrictEqual(current.consumerProvenance, copy.consumerProvenance))
      registry.setEnriched(copy);
  }
  return patch.aliases;
}
