import {isDeepStrictEqual} from 'node:util';

import type {DiscoveryOperationOptions, ProjectIdentity} from '../contracts.js';
import {createMetadataContext} from '../discovery/metadata.js';
import {lookup} from '../graph/lookup.js';
import {graphUpdate} from '../graph/observed.js';
import {ComponentRegistry} from '../registry/component-registry.js';
import {RegistrationIndex} from '../registry/registration-index.js';
import {Relocation} from '../registry/relocation.js';
import {decision} from '../work.js';
import type {SessionConfiguration} from './configuration.js';
import {
  Contributions,
  affectedModules,
  patchContributions,
  patchAliases,
} from './contributions.js';
import {refreshMemberOrder} from './member-order.js';
import type {ObservedTransition, SuppliedProgram} from './project-context.js';
import {ReferenceInputs} from './reference-inputs.js';
import {resolutionFiles, updateResolutions} from './resolution-inputs.js';
import type {SnapshotFactory} from './snapshot-factory.js';
import type {SessionState} from './state.js';
import {
  changedInputs,
  graphChanges,
  observedEdits,
  type ObservedEdits,
  retainRecords,
} from './supplied.js';

interface ProgramUpdate {
  project: ProjectIdentity;
  registry: ComponentRegistry;
  previous: SessionState | undefined;
  supplied: SuppliedProgram;
  configuration: SessionConfiguration;
  previousConfiguration: SessionConfiguration;
  snapshots: SnapshotFactory;
  overlays: ReadonlyMap<string, string>;
  timingChanged: boolean;
  options: DiscoveryOperationOptions | undefined;
}

interface Candidate {
  state: SessionState;
  registry: ComponentRegistry;
  transition?: Omit<ObservedTransition, 'generation'>;
}

/** Prepare an isolated candidate. Only the session can validate ownership
 * and atomically publish the new registry with its canonical program. */
export async function prepareProgramUpdate(
  update: ProgramUpdate
): Promise<Candidate> {
  const {previous, supplied, timingChanged} = update;
  if (!previous?.index || !previous.result) {
    decision('initial');
  } else if (supplied.resolutionChanges?.size) {
    decision('resolution-event');
  } else if (timingChanged) {
    decision('timing-mode');
  } else if (!supplied.documentEdit) {
    decision('verify-unobserved-inputs');
  } else {
    const observed = await observedEdits(
      previous,
      supplied,
      update.registry.activeScope,
      previous.contributions?.effects
    );
    const candidate =
      observed && (await observedSuccessor(update, previous, observed));
    if (candidate) {
      const {state, registry} = candidate;
      if (registry !== update.registry) {
        await refreshMemberOrder(
          [...registry.shiftedMembers(observed.edits)],
          registry,
          state,
          state.fullFragments
        );
      }
      return candidate;
    }

    decision('verify-uncertain-inputs');
  }

  return reconcile(update);
}

function newRegistry({project, supplied}: ProgramUpdate) {
  const registry = new ComponentRegistry(project);
  registry.extendScope(supplied.scope);
  return registry;
}

async function buildIndex(
  state: SessionState,
  configuration: SessionConfiguration
) {
  const context = await createMetadataContext(
    state.project.program,
    configuration.roots,
    state.indexGraph ?? state.graph,
    {recovery: state.recovery}
  );
  const contributions = new Contributions();
  contributions.effects.record(context.sourceFiles);
  state.index = new RegistrationIndex();
  await state.index.refresh({
    ...context,
    bindings: contributions.bindings,
    registrationTarget: contributions.registrationTarget,
  });
  state.contributions = contributions;
}

async function observedSuccessor(
  update: ProgramUpdate,
  previous: SessionState,
  observed: ObservedEdits
): Promise<Candidate | undefined> {
  const {supplied, registry, snapshots, configuration, options} = update;

  const {files, edits, importers} = observed;
  const state: SessionState = importers.length
    ? await snapshots.build({
        initial: supplied,
        graphRoots: supplied.scope,
        indexGraphRoots: configuration.roots,
        overlays: update.overlays,
        ...(supplied.metadataOverlays && {
          metadataOverlays: supplied.metadataOverlays,
        }),
        previous: {snapshot: previous, changedFiles: importers},
        observed,
        ...(options && {operation: options}),
      })
    : snapshots.reuse(supplied, previous);

  const baseSnapshotId = previous.snapshotId;
  const before = previous.indexGraph ?? previous.graph;
  const after = state.indexGraph ?? state.graph;
  if (importers.length) {
    const prior = lookup(before).modules;
    const current = lookup(after).modules;
    if (
      observed.added.some((file) => !current.has(file)) ||
      observed.removed.some((file) => !prior.has(file) || current.has(file))
    ) {
      decision('unexplained-membership');
      return;
    }

    if (
      state.sourceFiles !== previous.sourceFiles &&
      supplied.scope.some((file) => !state.sourceFiles.has(file))
    ) {
      decision('scope-membership-changed');
      return;
    }

    if (state.recovery !== previous.recovery) {
      decision('package-inputs-changed');
      await buildIndex(state, configuration);
      return {
        state,
        registry: newRegistry(update),
        transition: {
          baseSnapshotId,
          files,
          impact: 'shared',
          stableInputs: false,
        },
      };
    }
  }

  state.observation = supplied.documentEdit?.observation;
  const shifted = edits.size ? relocate(previous, edits, registry) : undefined;
  if (
    !importers.length &&
    files.length === edits.size &&
    (!edits.size || shifted)
  ) {
    const evidence = shifted ?? previous;
    state.index = evidence.index;
    state.contributions = evidence.contributions;
    state.fullFragments = evidence.fullFragments;
    state.consumerExports = previous.consumerExports;
    decision(edits.size ? 'local-implementation' : 'unchanged');
    return {
      state,
      registry: shifted?.registry ?? registry,
      transition: {
        baseSnapshotId,
        files,
        impact: edits.size ? 'local' : 'unchanged',
        stableInputs: true,
      },
    };
  }

  const {index, contributions, fullFragments} = shifted ?? previous;
  if (!index || !contributions) {
    return;
  }

  const graphChanges = graphUpdate(before, after);
  const changes = graphChanges
    ? [...new Set([...files, ...graphChanges.sources])]
    : files;
  updateResolutions(before, after, changes);
  const semantic = shifted
    ? changes.filter((file) => {
        if (!edits.has(file)) {
          return true;
        }
        const left = lookup(before).modules.get(file);
        const right = lookup(after).modules.get(file);
        return (
          !left ||
          !right ||
          left.packageName !== right.packageName ||
          left.packageVersion !== right.packageVersion
        );
      })
    : changes;
  if (semantic.length !== changes.length) {
    decision('retained-bindings');
  }

  const affected = affectedModules(before, after, [
    ...semantic,
    ...observed.reordered,
  ]);
  const patch = await patchContributions(
    {index, contributions, fullFragments, references: previous.references},
    state,
    affected,
    before,
    () =>
      snapshots.recovery(after, supplied.metadataOverlays ?? update.overlays)
  );
  state.contributions = patch.contributions;
  state.index = patch.index;
  state.fullFragments = patch.fullFragments;

  const successor = newRegistry(update);
  // One owner can have many independent registration sites in a shared file.
  successor.retainFrom(
    shifted?.registry ?? registry,
    {
      has(id) {
        const entry = index.get(id);
        const current = patch.index.get(id);
        return (
          !!entry &&
          !!current &&
          (entry === current || isDeepStrictEqual(entry, current))
        );
      },
    },
    affected,
    new Set(),
    patch.mapped
  );

  const exporters = affectedModules(
    previous.graph,
    state.graph,
    patch.selected
  );
  const reordered = lookup(previous.graph).order !== lookup(state.graph).order;
  const routes = graphUpdate(previous.graph, state.graph);
  if (routes) {
    // The first route controls the package identity even if membership is stable.
    for (const file of routes.sources) exporters.add(file);
  }

  state.consumerExports = await patchAliases(
    previous.consumerExports,
    state.graph,
    state.collector,
    patch.index,
    exporters,
    successor,
    reordered
  );
  decision('affected-sources');
  return {
    state,
    registry: successor,
    transition: {
      baseSnapshotId,
      files,
      impact: 'shared',
      stableInputs:
        resolutionFiles(state) === resolutionFiles(previous) &&
        resolutionFiles(state, 'directories') ===
          resolutionFiles(previous, 'directories') &&
        previous.sourceFiles === state.sourceFiles,
    },
  };
}

/** Move all indices with the same range proof before publishing any of them.
 * An unobserved refresh validates records separately against the new scope. */
function relocate(
  previous: SessionState,
  edits: ObservedEdits['edits'],
  registry?: ComponentRegistry,
  keepFragments = true
) {
  const index = previous.index?.relocate(edits);
  if (!index) {
    return;
  }
  const relocation = new Relocation(edits);
  let fullFragments = keepFragments ? previous.fullFragments : undefined;
  if (edits.size) {
    const changed = new Set(edits.keys());
    registry = registry?.relocate(changed, relocation);
    const owners = previous.contributions?.expand(changed) ?? changed;
    fullFragments = fullFragments?.relocate(owners, relocation);
  }

  const contributions = previous.contributions?.relocate(
    edits.keys(),
    relocation
  );
  if (!relocation.valid) {
    return;
  }
  return {index, registry, contributions, fullFragments};
}

async function reconcile(update: ProgramUpdate): Promise<Candidate> {
  const {supplied, snapshots, configuration, options, previous} = update;
  const {snapshot, project} = supplied;
  const scope = supplied.scope.map((name) => configuration.absolutePath(name));
  const inputs = previous && (await changedInputs(previous, project, options));
  const state: SessionState = await snapshots.build({
    initial: {snapshot, project},
    ...(supplied.metadataOverlays && {
      metadataOverlays: supplied.metadataOverlays,
    }),
    graphRoots: scope,
    indexGraphRoots: configuration.roots,
    validateSourceFiles: scope,
    overlays: update.overlays,
    ...(options && {operation: options}),
    ...(previous &&
      inputs && {previous: {snapshot: previous, changedFiles: inputs.files}}),
  });

  state.references = await ReferenceInputs.collect(
    project.program,
    state.indexGraph ?? state.graph,
    options
  );
  const metadataCurrent = previous?.recovery.artifacts.current(
    supplied.metadataOverlays ?? update.overlays
  );
  const changes =
    metadataCurrent && previous && inputs
      ? graphChanges(previous, state, inputs.files)
      : undefined;
  if (
    previous &&
    inputs &&
    changes?.length === 0 &&
    isDeepStrictEqual(configuration.roots, update.previousConfiguration.roots)
  ) {
    // Scope changes can alter consumer aliases without changing declarations.
    const keepFragments =
      !!previous.fullFragments &&
      isDeepStrictEqual(
        (previous.indexGraph ?? previous.graph).modules,
        (state.indexGraph ?? state.graph).modules
      );
    const retained = relocate(previous, inputs.edits, undefined, keepFragments);
    if (retained) {
      state.index = retained.index;
      state.contributions = retained.contributions;
      state.fullFragments = retained.fullFragments;
      state.recovery = previous.recovery;
    }
  }

  lookup(state.graph);
  if (state.indexGraph) {
    lookup(state.indexGraph);
  }
  const reused = !!state.index;
  if (!reused) {
    await buildIndex(state, configuration);
  }

  const registry = new ComponentRegistry(update.project);
  registry.extendScope(scope);
  if (previous && changes && inputs && (reused || !inputs.edits.size)) {
    state.consumerExports = await retainRecords(
      previous,
      state,
      changes,
      update.registry,
      registry,
      new Set(inputs.edits.keys())
    );
  }

  return {state, registry};
}
