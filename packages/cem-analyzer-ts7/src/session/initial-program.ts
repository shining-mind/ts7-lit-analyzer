import type {ProjectSnapshot} from '../graph/module-graph.js';

export interface InitialProgramLease {
  readonly version: number;
  readonly promise: Promise<ProjectSnapshot>;
  sourceFiles: ReadonlySet<string> | undefined;
  users: number;
  retired: boolean;
  transferred: boolean;
  disposePromise: Promise<void> | undefined;
  readonly settled: Promise<void>;
  settle(): void;
}

/** Shares cold programs without disposing one while another operation uses it. */
export class InitialProgramCache {
  private readonly entries = new Set<InitialProgramLease>();
  private current: InitialProgramLease | undefined;
  private version = 0;

  get sourceFiles(): ReadonlySet<string> | undefined {
    return this.current?.sourceFiles;
  }

  acquire(create: () => Promise<ProjectSnapshot>): InitialProgramLease {
    this.current ??= this.create(create);
    this.current.users += 1;
    return this.current;
  }

  async release(lease: InitialProgramLease): Promise<void> {
    lease.users -= 1;
    if (lease.users === 0 && lease.retired) {
      await this.dispose(lease);
    }
  }

  async invalidate(): Promise<void> {
    this.version += 1;
    if (this.current) {
      await this.retire(this.current);
    }
  }

  publishSourceFiles(
    lease: InitialProgramLease,
    sourceFiles: ReadonlySet<string>
  ): void {
    if (
      this.current === lease &&
      lease.version === this.version &&
      !lease.retired
    ) {
      lease.sourceFiles = sourceFiles;
    }
  }

  isCurrent(lease: InitialProgramLease): boolean {
    return (
      this.current === lease &&
      lease.version === this.version &&
      !lease.retired &&
      !lease.transferred
    );
  }

  consume(lease: InitialProgramLease): boolean {
    if (!this.isCurrent(lease)) {
      return false;
    }

    this.transfer(lease);
    return true;
  }

  transfer(lease: InitialProgramLease): void {
    if (lease.transferred) {
      return;
    }

    lease.transferred = true;
    if (this.current === lease) {
      this.current = undefined;
    }
    this.entries.delete(lease);
    lease.settle();
  }

  async retire(lease: InitialProgramLease): Promise<void> {
    lease.retired = true;
    if (this.current === lease) {
      this.current = undefined;
    }
    if (lease.users === 0) {
      await this.dispose(lease);
    }
  }

  async disposeAll(): Promise<void> {
    const entries = [...this.entries];
    this.current = undefined;
    for (const lease of entries) {
      lease.retired = true;
    }

    await Promise.all(
      entries.map((lease) =>
        lease.users === 0 ? this.dispose(lease) : lease.settled
      )
    );
  }

  private create(create: () => Promise<ProjectSnapshot>): InitialProgramLease {
    let settle!: () => void;
    const settled = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const lease: InitialProgramLease = {
      version: this.version,
      promise: create(),
      sourceFiles: undefined,
      users: 0,
      retired: false,
      transferred: false,
      disposePromise: undefined,
      settled,
      settle,
    };
    this.entries.add(lease);
    return lease;
  }

  private dispose(lease: InitialProgramLease): Promise<void> {
    if (lease.transferred) {
      return lease.settled;
    }

    lease.disposePromise ??= (async () => {
      try {
        const initial = await lease.promise;
        await initial.snapshot.dispose();
      } finally {
        this.entries.delete(lease);
        lease.settle();
      }
    })();
    return lease.disposePromise;
  }
}
