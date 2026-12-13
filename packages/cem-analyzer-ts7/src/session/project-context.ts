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
  SemanticReference,
  SourceRange,
} from '../contracts.js';
import type {SnapshotSemantics} from '../semantics/snapshot-semantics.js';
import {OperationQueue} from './operation-queue.js';
import {SnapshotRetention} from './snapshot-retention.js';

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
  /** A server-owned program is immutable for the lifetime of this context. */
  readonly supplied: (ProjectSnapshot & {scope: readonly string[]}) | undefined;
  private published: DiscoveryResult | undefined;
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
    supplied?: ProjectSnapshot & {scope: readonly string[]}
  ) {
    this.supplied = supplied;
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
  attach(detach: () => Promise<void>): API<boolean> {
    if (this.detach || this.active || this.closing) {
      throw new Error('Project context is already attached or disposed.');
    }

    this.detach = detach;
    return this.client;
  }

  /** @internal */
  detached(): void {
    this.detach = undefined;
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
  commit(state: PublishedSnapshot | undefined, result?: DiscoveryResult): void {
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
        if (!this.supplied) await this.client.close();
      }
    }
  }
}
