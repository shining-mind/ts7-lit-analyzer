import type {TrackedDocument} from './documents.js';
import type {CoordinatorLogger} from './logging.js';
import {ProjectRuntime} from './project-runtime.js';
import type {HostProjectAssociation, ProjectRouter} from './project-router.js';

export interface ProjectAssociationRegistryOptions {
  serverBacked?: boolean;
  router: ProjectRouter;
  logger: CoordinatorLogger;
  isDisposed(): boolean;
  maxResidentProjects(): number;
  invalidate?(runtime: ProjectRuntime): void;
  cancelPending(runtime: ProjectRuntime): void;
  isDocumentOpen(document: TrackedDocument): boolean;
}

/**
 * Owns document-to-project associations and their runtimes. Deduplicates
 * asynchronous routing and enforces bounded LRU residency without implementing
 * analysis or scheduling policies.
 */
export class ProjectAssociationRegistry {
  readonly associations = new Map<string, string>();
  readonly runtimes = new Map<string, ProjectRuntime>();
  activeProjectKey: string | undefined;

  private readonly serverBacked: boolean;
  private readonly reservations = new WeakSet<ProjectRuntime>();
  private readonly routing = new Map<string, Promise<void>>();
  private readonly router: ProjectRouter;
  private readonly logger: CoordinatorLogger;
  private readonly isDisposed: () => boolean;
  private readonly maxResidentProjects: () => number;
  private readonly invalidate: ProjectAssociationRegistryOptions['invalidate'];
  private readonly cancelPending: (runtime: ProjectRuntime) => void;
  private readonly isDocumentOpen: (document: TrackedDocument) => boolean;

  constructor(options: ProjectAssociationRegistryOptions) {
    this.serverBacked = !!options.serverBacked;
    this.router = options.router;
    this.logger = options.logger;
    this.isDisposed = options.isDisposed;
    this.maxResidentProjects = options.maxResidentProjects;
    this.invalidate = options.invalidate;
    this.cancelPending = options.cancelPending;
    this.isDocumentOpen = options.isDocumentOpen;
  }

  /** Associates a document with its project runtime, deduplicating concurrent requests. */
  async associate(document: TrackedDocument): Promise<void> {
    if (this.isDisposed() || this.associations.has(document.uri)) {
      return;
    }
    let pending = this.routing.get(document.uri);
    if (!pending) {
      pending = this.createAssociation(document).finally(() => {
        if (this.routing.get(document.uri) === pending)
          this.routing.delete(document.uri);
      });
      this.routing.set(document.uri, pending);
    }
    await pending;
  }

  // A routed but deferred server document has no session. Reserve a
  // slot before the first await and hold it through asynchronous creation.
  private occupies(runtime: ProjectRuntime, incoming: ProjectRuntime): boolean {
    return (
      runtime.resident &&
      (!this.serverBacked ||
        runtime === incoming ||
        !!runtime.serverProject ||
        this.reservations.has(runtime))
    );
  }

  needsEviction(incoming: ProjectRuntime): boolean {
    let count = 0;
    for (const runtime of this.runtimes.values()) {
      if (
        this.occupies(runtime, incoming) &&
        ++count > this.maxResidentProjects()
      )
        return true;
    }
    return false;
  }

  async admit(
    runtime: ProjectRuntime,
    operation: () => Promise<void>
  ): Promise<void> {
    this.reservations.add(runtime);
    try {
      await operation();
    } finally {
      this.reservations.delete(runtime);
    }
  }

  /** Marks a runtime active and immediately cancels its LRU eviction candidate. */
  activate(runtime: ProjectRuntime): void {
    this.activeProjectKey = runtime.association.key;
    runtime.lastUsed = Date.now();
    runtime.resident = true;
    // Keep focus while waiting for a save. An empty deferred project
    // needs no slot and must not interrupt a project that still has one.
    if (this.serverBacked && runtime.deferred) return;
    const candidate = this.needsEviction(runtime)
      ? this.evictionCandidate(runtime)
      : undefined;

    if (candidate) {
      this.invalidate?.(candidate);
      candidate.controller?.abort();
      candidate.stale = true;
      this.cancelPending(candidate);
    }
  }

  /**
   * Ensures the runtime is resident, evicting the least-recently-used non-active
   * runtime when the resident-project limit is reached. The evicted session is
   * disposed before execution can continue.
   */
  async makeResident(runtime: ProjectRuntime): Promise<void> {
    const residents = this.runtimes
      .values()
      .filter((candidate) => this.occupies(candidate, runtime))
      .toArray();
    for (
      let count = residents.length;
      count > this.maxResidentProjects();
      count--
    ) {
      const candidate =
        this.evictionCandidate(runtime) ??
        (this.activeProjectKey === runtime.association.key
          ? undefined
          : runtime);
      if (!candidate) break;
      candidate.controller?.abort();
      candidate.resident = false;
      candidate.stale = true;
      this.cancelPending(candidate);
      this.invalidate?.(candidate);
      await candidate.release();
      candidate.appliedOverlays.clear();
      candidate.savedVersions.clear();
      this.logger.verbose('project.evicted', {
        projectKey: candidate.association.key,
        reason: runtime.association.key,
      });
    }
  }

  runtimeFor(document: TrackedDocument): ProjectRuntime | undefined {
    const key = this.associations.get(document.uri);
    return key ? this.runtimes.get(key) : undefined;
  }

  forget(uri: string): void {
    this.routing.delete(uri);
    const key = this.associations.get(uri);
    this.associations.delete(uri);
    if (key) this.runtimes.get(key)?.openFiles.delete(uri);
  }

  async settled(): Promise<void> {
    await Promise.allSettled(this.routing.values());
  }

  private evictionCandidate(
    runtime: ProjectRuntime
  ): ProjectRuntime | undefined {
    return this.runtimes
      .values()
      .filter(
        (candidate) =>
          this.occupies(candidate, runtime) &&
          candidate !== runtime &&
          candidate.association.key !== this.activeProjectKey
      )
      .toArray()
      .sort((first, second) => first.lastUsed - second.lastUsed)[0];
  }

  private createAssociation(document: TrackedDocument): Promise<void> {
    return this.router.associate(document).then((association) => {
      if (this.isDisposed() || !this.isDocumentOpen(document)) {
        return;
      }
      this.associations.set(document.uri, association.key);
      const runtime = this.getOrCreateRuntime(association);
      runtime.openFiles.add(document.uri);
      this.logger.verbose('project.associated', {
        uri: document.uri,
        projectKey: association.key,
      });
    });
  }

  private getOrCreateRuntime(
    association: HostProjectAssociation
  ): ProjectRuntime {
    const existing = this.runtimes.get(association.key);
    if (existing) {
      existing.association = association;
      existing.resident = true;
      return existing;
    }
    const created = new ProjectRuntime(association);
    this.runtimes.set(association.key, created);
    return created;
  }
}
