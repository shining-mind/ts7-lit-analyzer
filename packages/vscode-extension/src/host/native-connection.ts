import {setTimeout as delay} from 'node:timers/promises';
import semver from 'semver';
import type {Disposable, ExtensionAPI, TypeScriptSDK} from 'typescript/vscode';
import {
  connectToServer,
  type ServerConnection,
} from '@ts7-lit-analyzer/analyzer-core/server';

const minimum = '7.1.0-beta';

export function checkSDK(version: unknown): void {
  if (
    typeof version !== 'string' ||
    !/^\d/.test(version) ||
    version.trim() !== version ||
    !semver.valid(version) ||
    semver.lt(version, minimum)
  ) {
    const detected =
      typeof version === 'string' && version ? version : 'unknown';
    throw new Error(
      `Active TypeScript SDK: ${detected}. Select TypeScript ${minimum} or newer in native-preview using the version picker or js/ts.tsdk.path.`
    );
  }
}

export type ConnectionState =
  | {status: 'connecting'}
  | {status: 'stylesheet'; connection: ServerConnection}
  | {status: 'ready'; connection: ServerConnection}
  | {status: 'unavailable'; message: string};

type Server = Pick<ExtensionAPI, 'onLanguageServerInitialized'>;

/** Isolates server epochs even when a restart selects the very same SDK. */
export class NativeConnection {
  private readonly editorFile: () => string;
  private readonly stylesheetDemand: () => boolean;
  private readonly report: (state: ConnectionState) => void;
  private readonly connect: typeof connectToServer;
  private readonly subscription: Disposable;
  private readonly pending = new Set<Promise<void>>();
  private readonly disconnects: number[] = [];
  private waiting: TypeScriptSDK | undefined;
  private attempt: AbortController | undefined;
  private active:
    | {
        sdk: TypeScriptSDK;
        connection: ServerConnection;
        mode: 'stylesheet' | 'checking' | 'ready';
      }
    | undefined;
  private closing: Promise<void> | undefined;

  constructor(
    server: Server,
    editorFile: () => string,
    report: (state: ConnectionState) => void,
    connect = connectToServer,
    stylesheetDemand = () => false
  ) {
    this.editorFile = editorFile;
    this.stylesheetDemand = stylesheetDemand;
    this.report = report;
    this.connect = connect;
    this.subscription = server.onLanguageServerInitialized((sdk) => {
      this.disconnects.length = 0;
      this.start(sdk);
    });
  }

  current(): ServerConnection | undefined {
    if (this.active?.sdk.isCurrent()) return this.active.connection;
    return undefined;
  }

  /** Only a failure of the still-active pipe can schedule a reconnect. */
  disconnected(connection: ServerConnection): void {
    if (this.active?.connection !== connection) return;
    const now = Date.now();
    while (this.disconnects.length && now - this.disconnects[0]! >= 60_000) {
      this.disconnects.shift();
    }
    this.disconnects.push(now);
    this.start(this.active.sdk);
  }

  resume(): void {
    const file = this.editorFile();
    if (this.waiting && (file || this.stylesheetDemand())) {
      this.start(this.waiting, true);
      return;
    }
    const active = this.active;
    if (!file || active?.mode !== 'stylesheet') return;
    active.mode = 'checking';
    const {connection, sdk} = active;
    const pending = connection
      .defaultProject(file, this.attempt?.signal)
      .catch(() => undefined)
      .then((project) => {
        if (active !== this.active || !sdk.isCurrent()) return;
        if (!project) {
          this.start(sdk);
          return;
        }
        active.mode = 'ready';
        this.report({status: 'ready', connection});
      });
    this.pending.add(pending);
    void pending.finally(() => this.pending.delete(pending));
  }

  private start(sdk: TypeScriptSDK, resuming = false): void {
    if (this.closing) return;
    this.waiting = undefined;
    this.attempt?.abort();
    const attempt = new AbortController();
    this.attempt = attempt;
    const previous = this.active;
    this.active = undefined;
    // Waiting for the first editor is part of the same connection attempt.
    if (!resuming) this.report({status: 'connecting'});
    const {signal} = attempt;
    // A dead pipe may never reply to a pending operation. Allow a new epoch
    // to start immediately, but retain cleanup for deactivation.
    if (previous) {
      const cleanup = Promise.allSettled([
        previous.connection.dispose({disconnected: true}),
      ]).then(() => {});
      this.pending.add(cleanup);
      void cleanup.then(() => this.pending.delete(cleanup));
    }
    // A server can accept the handshake and immediately drop every new pipe.
    if (this.disconnects.length > 3) {
      this.report({
        status: 'unavailable',
        message:
          'TypeScript repeatedly disconnected. Restart the TypeScript server.',
      });
      return;
    }
    const pending = this.initialize(sdk, signal).catch((error) => {
      if (!signal.aborted)
        this.report({
          status: 'unavailable',
          message: error instanceof Error ? error.message : String(error),
        });
    });
    this.pending.add(pending);
    void pending.then(() => this.pending.delete(pending));
  }

  private async initialize(
    sdk: TypeScriptSDK,
    signal: AbortSignal
  ): Promise<void> {
    if (signal.aborted) return;
    checkSDK(sdk.version);
    if (
      typeof sdk.initializeAPIConnection !== 'function' ||
      typeof sdk.isCurrent !== 'function'
    ) {
      throw new Error(
        'Enable a compatible TypeScript native-preview extension with API connection support.'
      );
    }
    for (const wait of [0, 100, 300]) {
      if (wait) await delay(wait, undefined, {signal});
      if (signal.aborted) return;
      if (!sdk.isCurrent())
        throw new Error(
          'The TypeScript SDK is no longer active. Restart the TypeScript server.'
        );
      if (!this.editorFile() && !this.stylesheetDemand()) {
        this.waiting = sdk;
        return;
      }

      const candidate = await this.tryConnect(sdk, signal);
      if (candidate) {
        const {connection, mode} = candidate;
        if (signal.aborted || !sdk.isCurrent()) {
          await connection.dispose();
          if (signal.aborted) return;
          throw new Error(
            'The active TypeScript SDK changed while connecting.'
          );
        }

        if (connection.disconnected.aborted) {
          await Promise.allSettled([connection.dispose({disconnected: true})]);
          continue;
        }
        this.active = {sdk, connection, mode};
        connection.disconnected.addEventListener(
          'abort',
          () => this.disconnected(connection),
          {once: true, signal}
        );
        this.report({status: mode, connection});
        if (mode === 'stylesheet') this.resume();
        return;
      }
    }
    throw new Error(
      `Cannot connect to TypeScript ${sdk.version}. Check native-preview compatibility and restart the TypeScript server.`
    );
  }

  private async tryConnect(
    sdk: TypeScriptSDK,
    signal: AbortSignal
  ): Promise<
    {connection: ServerConnection; mode: 'ready' | 'stylesheet'} | undefined
  > {
    let candidate: ServerConnection | undefined;
    try {
      const pipe = await sdk.initializeAPIConnection();
      if (signal.aborted || !sdk.isCurrent()) return;

      candidate = await this.connect(pipe);
      if (!signal.aborted && sdk.isCurrent()) {
        const fileName = this.editorFile();
        if (
          fileName
            ? await candidate.defaultProject(fileName, signal)
            : this.stylesheetDemand()
        ) {
          return {
            connection: candidate,
            mode: fileName ? 'ready' : 'stylesheet',
          };
        }
      }
    } catch {
      // Retry negotiation and lookup failures without logging the pipe endpoint.
    }

    if (candidate) await Promise.allSettled([candidate.dispose()]);
    return undefined;
  }

  dispose(): Promise<void> {
    this.closing ??= this.close();
    return this.closing;
  }

  private async close(): Promise<void> {
    this.subscription.dispose();
    this.attempt?.abort();
    const previous = this.active;
    this.active = undefined;
    await Promise.allSettled([...this.pending, previous?.connection.dispose()]);
  }
}
