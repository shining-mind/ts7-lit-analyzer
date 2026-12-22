import type {
  API,
  Checker,
  CreateSnapshotParams,
  Program,
  Snapshot,
  Type,
} from 'typescript/async';
import type {ProjectSnapshot} from '../graph/module-graph.js';
import type {Node} from 'typescript/ast';
import type {
  DiscoveryResult,
  DiscoveryOperationOptions,
  SemanticReference,
  SourceRange,
} from '../contracts.js';
import type {SnapshotSemantics} from '../semantics/snapshot-semantics.js';
import {readProgramSource, readProgramMetadata, countWork} from '../work.js';
import {mapInBatches} from '../batches.js';
import {assertNotCancelled} from './operations.js';
import {OperationQueue} from './operation-queue.js';
import {SnapshotRetention} from './snapshot-retention.js';

// A Program belongs to a single canonical snapshot. Admission, incremental
// verification and discovery need exactly the same membership evidence.
const membership = new WeakMap<Program, readonly string[]>();

export async function suppliedSourceNames(
  program: Program
): Promise<readonly string[]> {
  const cached = membership.get(program);
  if (cached) {
    return cached;
  }

  countWork('membershipLists');
  const names = Object.freeze([...(await program.getSourceFileNames())]);
  countWork('members', names.length);
  membership.set(program, names);
  return names;
}

// This is a scheduling hint only. A successor must still verify both inputs.
const prepared = new WeakSet<Program>();

export function inputsRead(program: Program): void {
  prepared.add(program);
}

// The client can carry over already loaded inputs when acquiring a successor.
// Request the previous half of the library comparison while its lease is
// current. Never use a path or default-library flag as proof of equality.
async function prepareLibraries(
  program: Program,
  options?: DiscoveryOperationOptions
) {
  if (prepared.has(program)) return;
  const names = await suppliedSourceNames(program);
  const candidates = names.filter((name) =>
    /(?:^|[/\\])lib(?:\.[^/\\]+)?\.d\.ts$/i.test(name)
  );
  await mapInBatches(candidates, 64, async (name) => {
    assertNotCancelled(options);
    if ((await readProgramMetadata(program, name))?.isDefaultLibrary) {
      assertNotCancelled(options);
      await readProgramSource(program, name);
    }
  });
  assertNotCancelled(options);
  inputsRead(program);
}

export interface ObservedSource {
  readonly fileName: string;
  readonly previousText: string;
  readonly text: string;
}

export interface ObservedTransition {
  readonly baseSnapshotId: string;
  readonly files: readonly string[];
  readonly generation: number;
  readonly impact: 'unchanged' | 'local' | 'shared';
  readonly stableInputs: boolean;
}

/** The owner acquires and validates a canonical program on the mutation queue. */
export interface SuppliedProgram extends ProjectSnapshot {
  /** Observed changes that may redirect imports without changing membership. */
  readonly resolutionChanges?: ReadonlySet<string>;
  /** Continuous observation since baseSnapshotId, revoked by assertCurrent. */
  readonly documentEdit?: ObservedSource & {
    readonly others?: readonly ObservedSource[];
    /** Aborts on the next change of any watched input. */
    observation?: AbortSignal;
    baseSnapshotId: string;
  };
  metadataOverlays?: ReadonlyMap<string, string>;
  metadataChanged?(): never;
  /** Index the configured project without admitting any source for full collection. */
  indexOnly?: true;
  scope: readonly string[];
  collectTiming?: boolean;
  validate?(
    result: DiscoveryResult,
    requiresSource: (fileName: string) => boolean
  ): Promise<void>;
  assertCurrent?(): void;
}

type Replace = (
  candidate: SuppliedProgram,
  options?: DiscoveryOperationOptions
) => Promise<void>;

interface PublishedSnapshot {
  snapshot: Snapshot;
  semantics: SnapshotSemantics;
}

interface SnapshotIdentity {
  project: {id: string};
  snapshotId: string;
}

/** Native values are valid only inside the owner's read operation. */
export interface SnapshotAccess {
  readonly program: Program;
  readonly checker: Checker;
  resolveType(reference: SemanticReference): Promise<Type>;
  expressionNode(
    fileName: string,
    range: SourceRange
  ): Promise<Node | undefined>;
  assertCurrent(): void;
}

/** One client, one ordered update stream and one lifetime for every final program. */
export class ProjectContext {
  private readonly client: API<boolean>;
  private lease: SuppliedProgram | undefined;
  private replace: Replace | undefined;

  get supplied(): SuppliedProgram | undefined {
    return this.lease;
  }

  private published: DiscoveryResult | undefined;

  private transition: ObservedTransition | undefined;

  get observedTransition() {
    return this.transition;
  }

  // The graph builder and a cold program lease can both unwind the same failed build.
  private readonly retired = new WeakMap<Snapshot, Promise<void>>();
  private active: PublishedSnapshot | undefined;
  private detach: (() => Promise<void>) | undefined;
  private closing: Promise<void> | undefined;
  /** @internal */
  readonly mutations = new OperationQueue();
  /** @internal */
  readonly overlays = new Map<string, string>();
  /** @internal */
  readonly retention: SnapshotRetention;

  constructor(
    client: API<boolean>,
    retentionBound?: number,
    supplied?: SuppliedProgram
  ) {
    this.lease = supplied;
    this.client = client;
    if (
      retentionBound !== undefined &&
      (!Number.isInteger(retentionBound) || retentionBound < 0)
    ) {
      throw new Error('retentionBound must be a non-negative integer.');
    }
    this.retention = new SnapshotRetention(retentionBound);
  }

  /** @internal */
  attach(detach: () => Promise<void>, replace: Replace): API<boolean> {
    if (this.detach || this.active || this.closing) {
      throw new Error('Project context is already attached or disposed.');
    }

    this.detach = detach;
    this.replace = replace;
    return this.client;
  }

  /** @internal */
  detached(): void {
    this.detach = undefined;
    this.replace = undefined;
  }

  /** Only the supplying owner can replace the fixed scope and its lease. */
  refresh(
    acquire: (base: Snapshot) => Promise<SuppliedProgram>,
    options?: DiscoveryOperationOptions & {observedEdit?: boolean}
  ): Promise<void> {
    return this.mutations.run(async () => {
      const previous = this.lease;
      if (!previous || !this.active || !this.replace || this.closing) {
        throw new Error('Expected an active supplied program.');
      }
      if (!options?.observedEdit) {
        await prepareLibraries(previous.project.program, options);
      }
      assertNotCancelled(options);
      if (this.closing)
        throw new Error('Project context is disposed or inactive.');
      const candidate = await acquire(previous.snapshot);
      if (candidate.snapshot === previous.snapshot) {
        throw new Error('A replacement requires an independent lease.');
      }
      try {
        if (
          previous.project.id !== candidate.project.id ||
          previous.project.configFileName !==
            candidate.project.configFileName ||
          previous.project.currentDirectory !==
            candidate.project.currentDirectory
        ) {
          throw new Error('Server project association changed.');
        }
        await this.replace(candidate, options);
      } catch (error) {
        await this.retireTemporary(candidate.snapshot);
        throw error;
      }
      await this.retention.retain(previous.snapshot);
    }, options);
  }

  /** @internal */
  createSnapshot(
    params: CreateSnapshotParams,
    base?: Snapshot
  ): Promise<Snapshot> {
    if (this.supplied) throw new Error('Cannot rebuild a supplied program.');
    return base ? base.update(params) : this.client.createSnapshot(params);
  }

  /** @internal */
  retireTemporary(snapshot: Snapshot): Promise<void> {
    let pending = this.retired.get(snapshot);
    if (!pending) {
      pending = snapshot.dispose();
      this.retired.set(snapshot, pending);
    }
    return pending;
  }

  /** @internal */
  commit(
    state: PublishedSnapshot | undefined,
    result?: DiscoveryResult,
    supplied?: SuppliedProgram,
    transition?: Omit<ObservedTransition, 'generation'>
  ): void {
    if (supplied) {
      const {snapshot, project, scope} = supplied;
      this.lease = {snapshot, project, scope};
      this.transition = transition &&
        result && {...transition, generation: result.generation};
    }
    if (state?.semantics !== this.active?.semantics) {
      this.active = state && {
        snapshot: state.snapshot,
        semantics: state.semantics,
      };
    }
    this.published = result;
  }

  /** Synchronous source of truth during retirement of the previous snapshot. */
  get committedResult(): DiscoveryResult | undefined {
    return this.published;
  }

  /** Capture synchronously so a replacement cannot overtake lease acquisition. */
  async read<T>(
    view: SnapshotIdentity,
    operation: (access: SnapshotAccess) => Promise<T>
  ): Promise<T> {
    const active = this.active;
    if (this.closing || !active)
      throw new Error('Project context is disposed or inactive.');
    const {semantics} = active;
    if (
      semantics.project.id !== view.project.id ||
      semantics.snapshotId !== view.snapshotId
    ) {
      throw new Error('The project snapshot was superseded.');
    }

    return this.retention.run(active.snapshot, async () => {
      let open = true;
      const checkLease = () => {
        if (!open) throw new Error('The snapshot lease has expired.');
      };

      try {
        return await operation({
          get program() {
            checkLease();
            return semantics.program;
          },
          get checker() {
            checkLease();
            return semantics.checker;
          },
          resolveType: async (reference) => {
            checkLease();
            return semantics.resolveType(reference);
          },
          expressionNode: async (fileName, range) => {
            checkLease();
            return semantics.expressionNode(fileName, range);
          },
          assertCurrent: () => {
            checkLease();
            if (this.active !== active || this.closing) {
              throw new Error('The project snapshot was superseded.');
            }
          },
        });
      } finally {
        open = false;
      }
    });
  }

  dispose(): Promise<void> {
    this.closing ??= this.close();
    return this.closing;
  }

  private async close(): Promise<void> {
    try {
      await this.detach?.();
    } finally {
      try {
        if (this.active) await this.retention.retain(this.active.snapshot);
        else if (this.supplied)
          await this.retireTemporary(this.supplied.snapshot);
        this.active = undefined;
        this.published = undefined;
        await this.retention.disposeAll();
      } finally {
        if (this.lease) this.lease = undefined;
        else await this.client.close();
      }
    }
  }
}
