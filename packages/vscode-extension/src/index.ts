import {analyzerPackageVersion} from '@ts7-lit-analyzer/analyzer-core';
import type {ExtensionAPI as NativeAPI} from 'typescript/vscode';
import {
  extensions,
  window,
  workspace,
  ExtensionMode,
  type ExtensionContext,
} from 'vscode';
import {
  EditorAnalysisCoordinator,
  type OrchestrationDiagnostic,
} from './host/coordinator.js';
import {editorFile, isSupported} from './host/documents.js';
import {ExtensionLogger} from './host/logging.js';
import {
  NativeConnection,
  type ConnectionState,
} from './host/native-connection.js';
import {NativeProjectRouter} from './host/native-project-router.js';
import {LitProviders} from './host/providers.js';
import {StylesheetProviders} from './host/stylesheet-providers.js';
import {readSettings} from './host/settings.js';

export interface ExtensionApi {
  analyzerVersion: string;
  orchestration: {
    snapshot(): OrchestrationDiagnostic;
    idle(): Promise<void>;
  };
}

let shutdown: (() => Promise<void>) | undefined;

export async function activate(
  context: ExtensionContext
): Promise<ExtensionApi> {
  const logger = new ExtensionLogger(readSettings().loggingLevel);
  let owner: NativeConnection | undefined;
  let coordinator: EditorAnalysisCoordinator | undefined;
  let closing = false;
  const draining = new Set<Promise<void>>();
  const providers = new LitProviders(() => coordinator, logger);
  providers.startup.connecting();
  const stylesheets = new StylesheetProviders(
    () => owner?.resume(),
    () => coordinator,
    logger
  );
  let firstInitialization = true;

  function stop() {
    const previous = coordinator;
    coordinator = undefined;
    stylesheets.connection(undefined);
    providers.reset();
    if (previous) {
      const pending = previous
        .dispose()
        .catch(() => logger.error('analysis.disposalFailed'));
      draining.add(pending);
      void pending.finally(() => draining.delete(pending));
    }
  }

  function report(state: ConnectionState) {
    if (closing) return;
    if (state.status === 'stylesheet') {
      stylesheets.connection(state.connection);
      return;
    }
    if (state.status !== 'ready') {
      stop();
      if (state.status === 'unavailable') {
        providers.startup.reset();
        logger.error('server.unavailable', {message: state.message});
      } else if (!firstInitialization) {
        providers.startup.connecting();
      }
      firstInitialization = false;
      return;
    }
    const {connection} = state;
    stylesheets.connection(connection);
    coordinator = new EditorAnalysisCoordinator({
      router: new NativeProjectRouter(owner!),
      server: {
        connection,
        current: () => owner?.current() === connection,
        disconnected: () => owner?.disconnected(connection),
        output: providers,
      },
      settings: readSettings(),
      logger,
    });
    coordinator.initialize();
    providers.startup.ready();
    logger.normal('server.ready');
  }

  const extension = extensions.getExtension<NativeAPI>(
    'TypeScriptTeam.native-preview'
  );
  try {
    const api = await extension?.activate();
    if (!api?.onLanguageServerInitialized)
      throw new Error('Missing native-preview API');
    owner = new NativeConnection(api, editorFile, report, undefined, () =>
      stylesheets.demand()
    );
  } catch {
    providers.startup.reset();
    logger.error('server.unavailable', {
      message:
        'Install and enable TypeScript Native Preview with TypeScript 7.1.0-beta or newer, then reload the window.',
    });
  }

  const subscriptions = [
    window.onDidChangeActiveTextEditor(() => owner?.resume()),
    workspace.onDidOpenTextDocument((document) => {
      if (isSupported(document)) owner?.resume();
    }),
    window.tabGroups.onDidChangeTabs(() => owner?.resume()),
    workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('ts7LitAnalyzer')) {
        const settings = readSettings();
        logger.setLevel(settings.loggingLevel);
        coordinator?.updateSettings(settings);
      }
    }),
  ];
  logger.normal('extension.activated', {version: analyzerPackageVersion});

  let cleanup: Promise<void> | undefined;
  async function close() {
    closing = true;
    providers.startup.reset();
    for (const subscription of subscriptions) subscription.dispose();
    stop();
    await Promise.all([...draining, stylesheets.dispose(), owner?.dispose()]);
    providers.dispose();
    logger.dispose();
  }
  shutdown = () => (cleanup ??= close());
  context.subscriptions.push({dispose: shutdown});
  return {
    analyzerVersion: analyzerPackageVersion,
    ...(context.extensionMode === ExtensionMode.Test && {
      testing: {
        logger,
        hover: providers.hover,
        colors: providers.colors,
        coordinator: () => coordinator,
        connection: () => owner?.current(),
      },
    }),
    orchestration: {
      snapshot: () =>
        coordinator?.snapshot() ?? {
          documents: [],
          runtimes: [],
          executing: false,
        },
      idle: async () => {
        await coordinator?.idle();
      },
    },
  };
}

export async function deactivate(): Promise<void> {
  await shutdown?.();
  shutdown = undefined;
}
