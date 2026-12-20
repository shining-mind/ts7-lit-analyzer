import type {ProjectRuntime} from './project-runtime.js';

interface Work {
  runtime: ProjectRuntime | undefined;
  admission(): boolean;
  attempt(): Promise<boolean>;
}

/** Two independent owners can progress. Unkeyed work is an exclusive barrier. */
export class ProjectWorkQueue {
  private readonly waiting: Work[] = [];
  private readonly retirements: Work[] = [];
  private readonly running = new Set<ProjectRuntime | undefined>();
  private readonly pending = new Set<Promise<unknown>>();

  private readonly independent: (
    runtime: ProjectRuntime,
    admission: boolean
  ) => boolean;

  constructor(
    independent: (runtime: ProjectRuntime, admission: boolean) => boolean
  ) {
    this.independent = independent;
  }

  run<T>(
    operation: () => Promise<T>,
    runtime?: ProjectRuntime,
    retry?: () => boolean
  ): Promise<T> {
    return this.enqueue(this.waiting, operation, runtime, retry);
  }

  // Removal drops the owner from the residency map immediately. Release
  // its slot before any queued admission can observe that lower count.
  retire(operation: () => Promise<void>): Promise<void> {
    return this.enqueue(this.retirements, operation);
  }

  private enqueue<T>(
    queue: Work[],
    operation: () => Promise<T>,
    runtime?: ProjectRuntime,
    retry?: () => boolean
  ): Promise<T> {
    const result = Promise.withResolvers<T>();
    this.pending.add(result.promise);
    queue.push({
      runtime,
      admission: retry ?? (() => false),
      attempt: async () => {
        try {
          const value = await operation();
          if (retry?.()) return true;
          result.resolve(value);
        } catch (error) {
          result.reject(error);
        }
        this.pending.delete(result.promise);
        return false;
      },
    });
    this.recheck();
    return result.promise;
  }

  recheck(): void {
    queueMicrotask(() => this.dispatch());
  }

  async settled(): Promise<void> {
    while (this.pending.size) await Promise.allSettled(this.pending);
  }

  private dispatch(): void {
    if (this.running.has(undefined)) return;
    const queue = this.retirements.length ? this.retirements : this.waiting;
    for (let i = 0; i < queue.length && this.running.size < 2;) {
      const job = queue[i]!;
      // Recheck LRU pressure synchronously at admission, including retries.
      // No owner may be released while another operation still holds it.
      const owner =
        job.runtime && this.independent(job.runtime, job.admission())
          ? job.runtime
          : undefined;
      if (!owner && (i > 0 || this.running.size)) return;
      if (this.running.has(owner)) {
        i++;
        continue;
      }
      queue.splice(i, 1);
      this.running.add(owner);
      void job.attempt().then((retry) => {
        this.running.delete(owner);
        if (retry) this.waiting.unshift(job);
        this.dispatch();
      });
      if (!owner || this.retirements.length) return;
    }
  }
}
