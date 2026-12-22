import type {
  AnalyzerWork,
  ServerConnection,
} from '@ts7-lit-analyzer/analyzer-core/server';
import type {TrackedDocument} from './documents.js';
import type {CoordinatorLogger} from './logging.js';
import type {ProjectRouter} from './project-router.js';
import type {ProjectRuntime} from './project-runtime.js';

let sequence = 0;
const elapsed = (ms: number) => Math.round(ms * 100) / 100;
function counters(): AnalyzerWork {
  return {counts: {}, paths: [], decisions: []};
}

interface RoutingEdits {
  lifetime: TrackedDocument['lifetime'];
  first: number;
  count: number;
  recent: Trigger[];
  reported: WeakMap<ProjectRuntime, {count: number; ids: number[]}>;
}

interface Trigger {
  deferred: boolean;
  session: symbol | undefined;
  id: number;
  action: string;
  file: string;
  time: number;
}

interface Batch {
  id: number;
  count: number;
  events: number[];
  first: number;
  cause: Trigger;
}
interface Resident {
  id: number;
  session: symbol | undefined;
  pending?: Batch;
  active?: {
    id: number;
    revision: number;
    work: AnalyzerWork;
    publication?: string;
    kept?: number;
  };
  accepted?: {id: number; revision: number};
}

export interface StartupWait {
  readonly session: symbol | undefined;
  readonly started: number;
}

export type FeatureKind =
  'completion' | 'definition' | 'hover' | 'colors' | 'colorPresentation';
type Outcome =
  | 'returned'
  | 'empty'
  | 'skipped'
  | 'deferred'
  | 'cancelled'
  | 'stale'
  | 'failed';

export class FeatureWork {
  readonly work = counters();
  readonly started: number;
  private executed = 0;
  private running = false;
  private reply?: {at: number; outcome: Outcome; results: number};
  private failed = false;
  mode: 'query' | 'prepared' | 'continuation' | 'skipped' = 'skipped';
  private readonly connection: ServerConnection | undefined;
  private readonly report: (fields: Record<string, unknown>) => void;
  constructor(
    connection: ServerConnection | undefined,
    report: (fields: Record<string, unknown>) => void,
    started = performance.now()
  ) {
    this.started = started;
    this.connection = connection;
    this.report = report;
  }

  async execute<T>(run: () => Promise<T>): Promise<T> {
    if (this.reply) return run();
    this.running = true;
    const start = performance.now();
    this.mode = 'query';
    try {
      return await (this.connection?.withWork
        ? this.connection.withWork(this.work, run)
        : run());
    } catch (error) {
      this.failed = true;
      throw error;
    } finally {
      this.executed += performance.now() - start;
      this.running = false;
      this.emit();
    }
  }

  finish(outcome: Outcome, results = 0) {
    if (this.reply) return;
    this.reply = {at: performance.now(), outcome, results};
    this.emit();
  }

  private emit() {
    if (!this.reply || this.running) return;
    const {at, outcome, results} = this.reply;
    const duration = performance.now() - this.started;
    this.report({
      outcome:
        this.failed && outcome !== 'cancelled' && outcome !== 'stale'
          ? 'failed'
          : outcome,
      mode: this.mode,
      results,
      durationMs: elapsed(duration),
      responseMs: elapsed(at - this.started),
      waitingMs: elapsed(Math.max(0, duration - this.executed)),
      executionMs: elapsed(this.executed),
      counts: this.connection?.withWork ? this.work.counts : null,
      checked: this.work.paths,
      decisions: this.work.decisions,
    });
  }
}

/** Bounded, opt-in correlation. Files identify documents. Opaque numbers
 * identify projects, events, shared runs and individual requests. */
export class EditorWork {
  private readonly projects = new WeakMap<ProjectRuntime, Resident>();
  private readonly triggers = new WeakMap<object, Trigger>();
  private readonly routingEdits = new Map<string, RoutingEdits>();

  private readonly logger: CoordinatorLogger;
  private readonly connection: ServerConnection | undefined;
  constructor(logger: CoordinatorLogger, connection?: ServerConnection) {
    this.logger = logger;
    this.connection = connection;
  }

  private resident(runtime: ProjectRuntime) {
    const session = this.logger.debugSession;
    let project = this.projects.get(runtime);
    if (!project || project.session !== session) {
      project = {id: ++sequence, session};
      this.projects.set(runtime, project);
    }
    return project;
  }

  event(
    action: string,
    doc: Pick<TrackedDocument, 'fileName' | 'version' | 'isDirty'>,
    deferred = false
  ) {
    if (!this.logger.debugEnabled) return;
    const id = ++sequence;
    const file = doc.fileName;
    this.logger.debug('work.document', {
      id,
      action,
      file,
      version: doc.version,
      dirty: doc.isDirty,
      deferred,
    });
    const trigger: Trigger = {
      id,
      action,
      file,
      deferred,
      time: performance.now(),
      session: this.logger.debugSession,
    };
    this.triggers.set(doc, trigger);
    return trigger;
  }

  /** Initial routing is deduplicated and can run before a project exists.
   * Revalidation inside analysis is already charged to that operation. */
  route(document: TrackedDocument, router: ProjectRouter) {
    if (!this.logger.debugEnabled) return router.associate(document);
    return this.measureRoute(document, router);
  }

  private async measureRoute(doc: TrackedDocument, router: ProjectRouter) {
    const trigger = this.triggers.get(doc);
    const session = this.logger.debugSession;
    const id = ++sequence;
    const work = counters();
    const start = performance.now();
    let outcome = 'failed';
    try {
      const association = await (this.connection?.withWork
        ? this.connection.withWork(work, () => router.associate(doc))
        : router.associate(doc));
      outcome = 'resolved';
      return association;
    } finally {
      if (this.logger.debugEnabled && session === this.logger.debugSession) {
        this.logger.debug('work.routing', {
          id,
          eventId: trigger?.session === session ? trigger?.id : undefined,
          file: doc.fileName,
          version: doc.version,
          outcome,
          executionMs: elapsed(performance.now() - start),
          counts: this.connection?.withWork ? work.counts : null,
        });
      }
    }
  }

  /** Edits can precede the first owner. Other residents may already
   * observe the same file as a dependency, so count each recipient once. */
  pendingOwner(doc: TrackedDocument, trigger: Trigger) {
    let edits = this.routingEdits.get(doc.uri);
    if (
      !edits ||
      edits.lifetime !== doc.lifetime ||
      edits.recent[0]?.session !== trigger.session
    ) {
      edits = {
        lifetime: doc.lifetime,
        first: trigger.time,
        count: 0,
        recent: [],
        reported: new WeakMap(),
      };
      this.routingEdits.set(doc.uri, edits);
    }
    edits.count++;
    if (edits.recent.length === 8) edits.recent.shift();
    edits.recent.push(trigger);
    return edits;
  }

  finishRouting(doc: TrackedDocument, owner?: ProjectRuntime) {
    const edits = this.routingEdits.get(doc.uri);
    if (!edits || edits.lifetime !== doc.lifetime) return;
    this.routingEdits.delete(doc.uri);
    if (
      !owner ||
      !this.logger.debugEnabled ||
      edits.recent[0]?.session !== this.logger.debugSession
    )
      return;
    const seen = edits.reported.get(owner);
    const unreported = edits.count - (seen?.count ?? 0);
    if (!unreported) return;
    const remaining = edits.recent.filter(
      (item) => !seen?.ids.includes(item.id)
    );
    for (const trigger of remaining) this.note(owner, trigger);
    const batch = this.resident(owner).pending;
    if (batch) {
      batch.count += unreported - remaining.length;
      batch.first = Math.min(batch.first, edits.first);
    }
  }

  note(
    runtime: ProjectRuntime,
    trigger: Trigger | undefined,
    routing?: RoutingEdits
  ) {
    if (
      !this.logger.debugEnabled ||
      !trigger ||
      trigger.session !== this.logger.debugSession
    )
      return;
    if (routing) {
      const seen = routing.reported.get(runtime) ?? {count: 0, ids: []};
      seen.count++;
      if (seen.ids.length === 8) seen.ids.shift();
      seen.ids.push(trigger.id);
      routing.reported.set(runtime, seen);
    }
    const project = this.resident(runtime);
    const batch = (project.pending ??= {
      id: ++sequence,
      count: 0,
      events: [],
      first: trigger.time,
      cause: trigger,
    });
    batch.cause = trigger;
    batch.count++;
    if (batch.events.length === 8) batch.events.shift();
    batch.events.push(trigger.id);
    this.logger.debug('work.scheduled', {
      eventId: trigger.id,
      project: project.id,
      run: batch.id,
      deferred: trigger.deferred || runtime.deferred,
    });
  }

  counters(runtime: ProjectRuntime) {
    if (this.logger.debugEnabled) return this.resident(runtime).active?.work;
    return;
  }

  publication(runtime: ProjectRuntime, status: string, kept: number) {
    if (!this.logger.debugEnabled) return;
    const active = this.resident(runtime).active;
    if (active) {
      active.publication = status;
      active.kept = kept;
    }
  }

  analysis(runtime: ProjectRuntime, run: () => Promise<void>): Promise<void> {
    if (!this.logger.debugEnabled) return run();
    return this.measure(runtime, run);
  }

  private async measure(runtime: ProjectRuntime, run: () => Promise<void>) {
    const project = this.resident(runtime);
    const batch = project.pending;
    delete project.pending;
    const id = batch?.id ?? ++sequence;
    const {revision} = runtime;
    const start = performance.now();
    const work = counters();
    project.active = {id, revision, work};
    let failed = false;
    try {
      if (this.connection?.withWork) await this.connection.withWork(work, run);
      else await run();
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      const current = runtime.resident && revision === runtime.revision;
      const {publication, kept} = project.active;
      delete project.active;
      if (
        this.logger.debugEnabled &&
        project.session === this.logger.debugSession
      ) {
        const rejected = publication && publication !== 'accepted';
        const outcome = !current
          ? 'cancelled'
          : failed
            ? 'failed'
            : rejected
              ? publication
              : runtime.error
                ? 'failed'
                : runtime.acceptedRevision === revision && !runtime.stale
                  ? 'accepted'
                  : 'superseded';
        const accepted = outcome === 'accepted';
        if (accepted) project.accepted = {id, revision};
        this.logger.debug('work.analysis', {
          id,
          project: project.id,
          revision,
          outcome,
          generation: accepted ? runtime.view?.generation : undefined,
          events: batch?.events,
          eventCount: batch?.count ?? 0,
          action: batch?.cause.action ?? 'refresh',
          file: batch?.cause.file,
          documents: runtime.openFiles.size,
          kept,
          waitingMs: batch && elapsed(start - batch.first),
          executionMs: elapsed(performance.now() - start),
          counts: this.connection?.withWork ? work.counts : null,
          checked: work.paths,
          decisions: work.decisions,
        });
      }
    }
  }

  feature(
    runtime: ProjectRuntime | undefined,
    kind: FeatureKind,
    file: string,
    version: number,
    offset: number,
    wait?: StartupWait
  ) {
    if (
      !this.logger.debugEnabled ||
      (wait && wait.session !== this.logger.debugSession)
    )
      return;
    const startupMs = wait
      ? elapsed(performance.now() - wait.started)
      : undefined;
    const project = runtime && this.resident(runtime);
    const id = ++sequence;
    const revision = runtime?.revision;
    const session = this.logger.debugSession;
    const shared = project?.active ?? project?.accepted;
    const run =
      project?.pending?.id ??
      (shared?.revision === revision ? shared?.id : undefined);
    return new FeatureWork(
      this.connection,
      (fields) => {
        if (this.logger.debugEnabled && session === this.logger.debugSession)
          this.logger.debug('work.feature', {
            id,
            kind,
            file,
            version,
            offset,
            project: project?.id,
            revision,
            run,
            ...(startupMs !== undefined && {startupMs}),
            ...fields,
          });
      },
      wait?.started
    );
  }
}
