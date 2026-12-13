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
  | {status: 'ready'; connection: ServerConnection}
  | {status: 'unavailable'; message: string};

type Server = Pick<ExtensionAPI, 'onLanguageServerInitialized'>;

/** Isolates server epochs even when a restart selects the very same SDK. */
export class NativeConnection {
  private readonly editorFile: () => string;
  private readonly report: (state: ConnectionState) => void;
  private readonly connect: typeof connectToServer;
  private readonly subscription: Disposable;
  private readonly pending = new Set<Promise<void>>();
  private attempt: AbortController | undefined;
  private active:
    {sdk: TypeScriptSDK; connection: ServerConnection} | undefined;
  private closing: Promise<void> | undefined;

  constructor(
    server: Server,
    editorFile: () => string,
    report: (state: ConnectionState) => void,
    connect = connectToServer
  ) {
    this.editorFile = editorFile;
    this.report = report;
    this.connect = connect;
    this.subscription = server.onLanguageServerInitialized((sdk) =>
      this.start(sdk)
    );
  }

  current(): ServerConnection | undefined {
    if (this.active?.sdk.isCurrent()) return this.active.connection;
    return undefined;
  }

  /** Only a failure of the still-active pipe can schedule a reconnect. */
  disconnected(connection: ServerConnection): void {
    if (this.active?.connection === connection) this.start(this.active.sdk);
  }

  private start(sdk: TypeScriptSDK): void {
    if (this.closing) return;
    this.attempt?.abort();
    const attempt = new AbortController();
    this.attempt = attempt;
    const previous = this.active;
    this.active = undefined;
    this.report({status: 'connecting'});
    const {signal} = attempt;
    const pending = this.initialize(sdk, signal, previous?.connection).catch(
      (error) => {
        if (!signal.aborted)
          this.report({
            status: 'unavailable',
            message: error instanceof Error ? error.message : String(error),
          });
      }
    );
    this.pending.add(pending);
    void pending.then(() => this.pending.delete(pending));
  }

  private async initialize(
    sdk: TypeScriptSDK,
    signal: AbortSignal,
    previous?: ServerConnection
  ): Promise<void> {
    // A disconnected server may reject snapshot release. Recovery must
    // still open a new pipe after local cleanup settles.
    if (previous) await Promise.allSettled([previous.dispose()]);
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
      const connection = await this.tryConnect(sdk, signal);
      if (connection) {
        if (signal.aborted || !sdk.isCurrent()) {
          await connection.dispose();
          if (signal.aborted) return;
          throw new Error(
            'The active TypeScript SDK changed while connecting.'
          );
        }

        this.active = {sdk, connection};
        this.report({status: 'ready', connection});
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
  ): Promise<ServerConnection | undefined> {
    let candidate: ServerConnection | undefined;
    try {
      const pipe = await sdk.initializeAPIConnection();
      if (signal.aborted || !sdk.isCurrent()) return;

      candidate = await this.connect(pipe);
      if (!signal.aborted && sdk.isCurrent()) {
        const fileName = this.editorFile();
        if (fileName && (await candidate.defaultProject(fileName, signal))) {
          return candidate;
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
