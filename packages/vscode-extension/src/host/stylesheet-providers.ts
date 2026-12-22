import {readFile, realpath, stat} from 'node:fs/promises';
import {dirname, isAbsolute, join, relative, sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {
  stylesheetHasPartReceivers,
  stylesheetVariable,
  stylesheetVariables,
} from '@ts7-lit-analyzer/analyzer-core';
import {
  ServerSynchronizationError,
  type ServerConnection,
  type ServerProject,
} from '@ts7-lit-analyzer/analyzer-core/server';
import {
  CompletionItem,
  CompletionItemKind,
  Diagnostic,
  DiagnosticSeverity,
  EventEmitter,
  languages,
  Range,
  TabInputText,
  window,
  workspace,
  type CancellationToken,
  type TextDocument,
} from 'vscode';
import {isSupported} from './documents.js';
import type {CoordinatorLogger} from './logging.js';
import {diskText} from './server-analysis.js';
import {readSettings} from './settings.js';
import type {EditorAnalysisCoordinator} from './coordinator.js';

const selector = ['css', 'scss'].map((language) => ({
  scheme: 'file',
  language,
}));
const source = 'ts7-lit-analyzer';
const inputPattern = '**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,json}';

type Language = 'css' | 'scss';

interface Stylesheet {
  document: TextDocument;
  language: Language;
  version: number;
  demand: boolean;
  config?: string;
  diskChanges: Set<string>;
  controller: AbortController;
}

interface ProjectLease {
  connection: ServerConnection;
  project: ServerProject;
  revision: number;
}

function languageOf(document: TextDocument): Language | undefined {
  if (
    document.uri.scheme === 'file' &&
    (document.languageId === 'css' || document.languageId === 'scss')
  ) {
    return document.languageId;
  }
  return;
}

function contains(root: string, file: string) {
  const path = relative(root, file);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

async function stylesheetFiles(document: TextDocument, variables = false) {
  const folder = workspace.getWorkspaceFolder(document.uri);
  if (!workspace.isTrusted || !folder || folder.uri.scheme !== 'file') return;
  const root = folder.uri.fsPath;
  const boundary = await realpath(root);
  let manifest: string | undefined;
  for (
    let directory = dirname(document.fileName);
    contains(root, directory);
    directory = dirname(directory)
  ) {
    if (!contains(boundary, await realpath(directory))) return;
    if (variables && manifest === undefined) {
      const file = join(directory, 'custom-elements.json');
      const info = await stat(file, {throwIfNoEntry: false});
      if (info?.isFile()) {
        const path = await realpath(file);
        manifest =
          info.size <= 32 * 1024 * 1024 &&
          contains(await realpath(directory), path)
            ? await readFile(path, 'utf8')
            : '';
      }
    }
    const config = join(directory, 'tsconfig.json');
    if ((await stat(config, {throwIfNoEntry: false}))?.isFile()) {
      const path = await realpath(config);
      if (!contains(boundary, path)) return;
      // Native Preview indexes the workspace spelling, including directory
      // aliases. Keep it aligned with document and watcher paths.
      return {config, manifest};
    }
    if (directory === root) break;
  }
  return {config: undefined, manifest};
}

export class StylesheetProviders {
  private readonly diagnostics = languages.createDiagnosticCollection(
    source + '-stylesheet'
  );
  private readonly sheets = new Map<string, Stylesheet>();
  private readonly projects = new Map<string, ProjectLease>();
  private readonly changes = new EventEmitter<void>();
  private readonly registrations;
  private readonly logger: CoordinatorLogger;
  private readonly activateConnection: () => void;
  private readonly coordinator: () => EditorAnalysisCoordinator | undefined;
  private active: ServerConnection | undefined;
  private tail = Promise.resolve();
  private refresh: ReturnType<typeof setTimeout> | undefined;
  private watcher:
    ReturnType<typeof workspace.createFileSystemWatcher> | undefined;
  private revision = 0;
  private closed = false;

  constructor(
    activateConnection: () => void,
    coordinator: () => EditorAnalysisCoordinator | undefined,
    logger: CoordinatorLogger
  ) {
    this.activateConnection = activateConnection;
    this.coordinator = coordinator;
    this.logger = logger;
    this.registrations = [
      window.tabGroups.onDidChangeTabs(() => this.reconcileTabs()),
      workspace.onDidOpenTextDocument((document) => {
        this.reconcileTabs();
        if (isSupported(document)) this.invalidateInputs();
      }),
      workspace.onDidChangeWorkspaceFolders(() => {
        this.reconcileTabs();
        this.invalidateInputs();
      }),
      workspace.onDidChangeTextDocument(({document, contentChanges}) => {
        if (!contentChanges.length) return;
        if (languageOf(document)) this.reconcileTabs();
        else if (isSupported(document)) this.invalidateInputs();
      }),
      workspace.onDidCloseTextDocument((document) => {
        this.reconcileTabs();
        if (isSupported(document)) this.invalidateInputs();
      }),
      workspace.onDidSaveTextDocument((document) => {
        if (isSupported(document) || document.fileName.endsWith('.json'))
          this.invalidateInputs();
      }),
      languages.registerCompletionItemProvider(
        selector,
        {
          provideCompletionItems: (document, position, token) =>
            this.complete(document, document.offsetAt(position), token),
        },
        '(',
        '-'
      ),
    ];
    this.reconcileTabs();
  }

  demand() {
    return !this.closed && this.sheets.values().some((sheet) => sheet.demand);
  }

  connection(connection: ServerConnection | undefined) {
    if (this.active === connection) return;
    this.active = connection;
    this.invalidateInputs();
    this.changes.fire();
  }

  private reconcileTabs() {
    if (this.closed) return;
    const tabs = new Set(
      window.tabGroups.all.flatMap((group) =>
        group.tabs.flatMap(({input}) =>
          input instanceof TabInputText ? [input.uri.toString(true)] : []
        )
      )
    );
    const remaining = new Set(this.sheets.keys());
    let changed = false;
    for (const document of workspace.textDocuments) {
      const key = document.uri.toString(true);
      const language = languageOf(document);
      if (
        !language ||
        !tabs.has(key) ||
        !workspace.getWorkspaceFolder(document.uri)
      )
        continue;
      remaining.delete(key);
      const previous = this.sheets.get(key);
      if (
        previous?.document === document &&
        previous.version === document.version &&
        previous.language === language
      )
        continue;
      previous?.controller.abort();
      this.diagnostics.delete(document.uri);
      const demand = stylesheetHasPartReceivers(document.getText(), language);
      this.sheets.set(key, {
        document,
        language,
        version: document.version,
        demand,
        controller: new AbortController(),
        diskChanges: previous?.diskChanges ?? new Set(),
        ...(demand && previous?.config ? {config: previous.config} : {}),
      });
      changed = true;
    }
    for (const key of remaining) {
      const sheet = this.sheets.get(key)!;
      sheet.controller.abort();
      this.diagnostics.delete(sheet.document.uri);
      this.sheets.delete(key);
      changed = true;
    }
    if (!changed) return;
    if (this.demand()) {
      if (!this.watcher) {
        const watch = workspace.createFileSystemWatcher(inputPattern);
        watch.onDidCreate((uri) => this.invalidateInputs(uri.fsPath));
        watch.onDidChange((uri) => this.invalidateInputs(uri.fsPath));
        watch.onDidDelete((uri) => this.invalidateInputs(uri.fsPath));
        this.watcher = watch;
      }
      this.activateConnection();
    } else {
      this.watcher?.dispose();
      this.watcher = undefined;
    }
    this.schedule();
  }

  private invalidateInputs(changed?: string) {
    if (this.closed || !this.demand()) return;
    this.revision++;
    for (const sheet of this.sheets.values()) {
      if (changed && sheet.demand && /\.[cm]?[jt]sx?$/i.test(changed)) {
        sheet.diskChanges.add(changed);
      }
      sheet.controller.abort();
      sheet.controller = new AbortController();
      this.diagnostics.delete(sheet.document.uri);
    }
    this.schedule();
  }

  private schedule() {
    if (this.refresh) clearTimeout(this.refresh);
    this.refresh = setTimeout(() => {
      this.refresh = undefined;
      void this.run(async () => {
        for (const sheet of this.sheets.values()) {
          if (sheet.demand && this.active) await this.publish(sheet);
        }
        await this.pruneProjects();
      }).catch((error: unknown) =>
        this.logger.verbose('stylesheet.refreshFailed', {error: String(error)})
      );
    }, readSettings().debounceMs);
  }

  private run<T>(operation: () => Promise<T>) {
    const work = this.tail.then(operation);
    this.tail = work.then(
      () => {},
      () => {}
    );
    return work;
  }

  private async awaitConnection(signal: AbortSignal) {
    if (this.active || signal.aborted) return this.active;
    const pending = Promise.withResolvers<ServerConnection | undefined>();
    const change = this.changes.event(() => {
      if (this.active) pending.resolve(this.active);
    });
    const abort = () => pending.resolve(undefined);
    signal.addEventListener('abort', abort, {once: true});
    const timer = setTimeout(abort, 4000);
    try {
      return await pending.promise;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      change.dispose();
    }
  }

  private async forSheet(
    sheet: Stylesheet,
    connection: ServerConnection,
    offset?: number,
    token?: CancellationToken
  ) {
    const {document, language, version} = sheet;
    const controller = new AbortController();
    const subscription = token?.onCancellationRequested(() =>
      controller.abort()
    );
    const signal = AbortSignal.any([
      controller.signal,
      sheet.controller.signal,
      connection.disconnected,
    ]);
    const revision = this.revision;
    const current = () =>
      !this.closed &&
      !signal.aborted &&
      !token?.isCancellationRequested &&
      this.active === connection &&
      this.revision === revision &&
      document.version === version &&
      this.sheets.get(document.uri.toString(true)) === sheet;
    try {
      if (!current()) return;
      const config = (await stylesheetFiles(document))?.config;
      if (!current()) return;
      if (config === undefined) {
        delete sheet.config;
        return;
      }
      sheet.config = config;
      const root = workspace
        .getWorkspaceFolder(document.uri)
        ?.uri.toString(true);
      const text = document.getText();
      const warm =
        root && this.coordinator()?.configuredFeature(config, root, signal);
      if (warm) {
        const result = await warm((project, accepted) =>
          project.stylesheetParts(text, language, offset, accepted)
        );
        if (current() && result) {
          sheet.diskChanges.clear();
          const previous = this.projects.get(config);
          if (previous) {
            this.projects.delete(config);
            await previous.project.dispose();
          }
          return current() ? result : undefined;
        }
        return;
      }
      const expected = new Map(
        workspace.textDocuments.flatMap((input) =>
          input.isDirty &&
          isSupported(input) &&
          workspace.getWorkspaceFolder(input.uri)?.uri.toString(true) === root
            ? [[input.fileName, input.getText()] as const]
            : []
        )
      );
      const absent = new Set<string>();
      const verifyRoots = new Set<string>();
      for (const file of sheet.diskChanges) {
        if (expected.has(file)) continue;
        const text = await diskText(file, signal);
        if (text === undefined) {
          absent.add(file);
        } else {
          expected.set(file, text);
          verifyRoots.add(file);
        }
      }
      const options = {expected, absent, verifyRoots, isCurrent: current};
      let lease = this.projects.get(config);
      if (lease && lease.connection !== connection) {
        this.projects.delete(config);
        await lease.project.dispose();
        lease = undefined;
      }
      for (const wait of [0, 40, 100, 250]) {
        try {
          if (wait) await delay(wait, undefined, {signal});
          if (!current()) return;
          if (!lease) {
            await this.pruneProjects(config);
            const project = await connection.openStylesheetProject(
              config,
              signal,
              options
            );
            lease = {project, connection, revision};
          } else if (lease.revision !== revision) {
            await connection.refreshStylesheetProject(
              lease.project,
              signal,
              options
            );
            lease.revision = revision;
          }
          this.projects.delete(config);
          this.projects.set(config, lease);
          break;
        } catch (error) {
          if (!current()) return;
          if (!(error instanceof ServerSynchronizationError) || wait === 250)
            throw error;
          // A project opened only by the API can retain a closed file
          // after a disk edit. Release our claim once before the final
          // attempt and validate the replacement against the same text.
          if (lease && wait === 100 && sheet.diskChanges.size) {
            this.projects.delete(config);
            await lease.project.dispose();
            lease = undefined;
          }
        }
      }
      if (!lease || lease.revision !== revision || !current()) return;
      const result = await lease.project.stylesheetParts(
        text,
        language,
        offset,
        signal
      );
      if (!current()) return;
      sheet.diskChanges.clear();
      return result;
    } finally {
      subscription?.dispose();
    }
  }

  private async pruneProjects(opening?: string) {
    const max = readSettings().maxResidentProjects;
    const needed = new Set(
      [...this.sheets.values()]
        .filter((sheet) => sheet.demand)
        .map((sheet) => sheet.config)
    );
    for (const [config, lease] of this.projects) {
      if (
        lease.connection !== this.active ||
        !needed.has(config) ||
        (opening && this.projects.size >= max && config !== opening)
      ) {
        this.projects.delete(config);
        await lease.project.dispose();
      }
    }
  }

  private async publish(sheet: Stylesheet) {
    const connection = this.active;
    if (!connection) return;
    const {document, controller, version} = sheet;
    try {
      const result = await this.forSheet(sheet, connection);
      if (
        !result?.severity ||
        controller.signal.aborted ||
        version !== document.version ||
        this.active !== connection
      )
        return;
      this.diagnostics.set(
        document.uri,
        result.findings.map(({range, message}) => {
          const item = new Diagnostic(
            new Range(
              document.positionAt(range.start),
              document.positionAt(range.end)
            ),
            message,
            result.severity === 'error'
              ? DiagnosticSeverity.Error
              : DiagnosticSeverity.Warning
          );
          item.source = source;
          item.code = 'no-undocumented-css-part';
          return item;
        })
      );
    } catch (error) {
      if (!controller.signal.aborted && this.active === connection)
        this.logger.verbose('stylesheet.analysisFailed', {
          error: String(error),
        });
    }
  }

  private async complete(
    document: TextDocument,
    offset: number,
    token: CancellationToken
  ) {
    this.reconcileTabs();
    const sheet = this.sheets.get(document.uri.toString(true));
    if (!sheet || token.isCancellationRequested) return;
    const variable = stylesheetVariable(
      document.getText(),
      sheet.language,
      offset
    );
    if (!variable && !sheet.demand) return;
    const controller = new AbortController();
    const subscription = token.onCancellationRequested(() =>
      controller.abort()
    );
    try {
      const signal = AbortSignal.any([
        controller.signal,
        sheet.controller.signal,
      ]);
      let completions;
      if (variable) {
        const revision = this.revision;
        const files = await stylesheetFiles(document, true);
        if (!files || signal.aborted) return;
        const {config, manifest} = files;
        const root = workspace
          .getWorkspaceFolder(document.uri)
          ?.uri.toString(true);
        const warm =
          config &&
          root &&
          this.coordinator()?.configuredFeature(config, root, signal);
        const lease = config ? this.projects.get(config) : undefined;
        const view = warm
          ? await warm(async (project) => project.current())
          : lease?.revision === revision
            ? lease.project.current()
            : undefined;
        if (revision !== this.revision) return;
        completions = stylesheetVariables(variable, view, manifest);
      } else {
        const connection = await this.awaitConnection(signal);
        if (!connection || token.isCancellationRequested) return;
        const result = await this.run(() =>
          this.forSheet(sheet, connection, offset, token)
        );
        completions = result?.completions;
      }
      if (
        !completions ||
        signal.aborted ||
        document.version !== sheet.version ||
        token.isCancellationRequested
      )
        return;
      return completions.map(({name, range, description}) => {
        const item = new CompletionItem(name, CompletionItemKind.Field);
        item.range = new Range(
          document.positionAt(range.start),
          document.positionAt(range.end)
        );
        if (description) item.documentation = description;
        return item;
      });
    } catch (error) {
      if (!token.isCancellationRequested)
        this.logger.verbose('stylesheet.completionFailed', {
          error: String(error),
        });
      return;
    } finally {
      subscription.dispose();
    }
  }

  async dispose() {
    this.closed = true;
    for (const subscription of this.registrations) subscription.dispose();
    for (const sheet of this.sheets.values()) sheet.controller.abort();
    this.sheets.clear();
    this.changes.dispose();
    this.watcher?.dispose();
    this.diagnostics.dispose();
    if (this.refresh) clearTimeout(this.refresh);
    await this.run(() => this.pruneProjects());
  }
}
