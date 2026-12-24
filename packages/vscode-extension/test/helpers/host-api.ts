import * as vscode from 'vscode';
import type {ServerConnection} from '@ts7-lit-analyzer/analyzer-core/server';
import type {ExtensionApi} from '../../src/index.js';
import type {EditorAnalysisCoordinator} from '../../src/host/coordinator.js';
import type {ExtensionLogger} from '../../src/host/logging.js';
import type {LitProviders} from '../../src/host/providers.js';

/** Test-mode observations of a connected coordinator. */
export interface TestCoordinator {
  external: EditorAnalysisCoordinator['external'];
  feature: EditorAnalysisCoordinator['feature'];
  completion: EditorAnalysisCoordinator['completion'];
  scheduler: EditorAnalysisCoordinator['scheduler'];
  runtimes: EditorAnalysisCoordinator['runtimes'];
  associations: EditorAnalysisCoordinator['associations'];
  settings: EditorAnalysisCoordinator['settings'];
  tracker: EditorAnalysisCoordinator['tracker'];
  host: NonNullable<EditorAnalysisCoordinator['host']> & {
    output: {
      continuation: {
        pending: LitProviders['continuation']['pending'];
        ready: LitProviders['continuation']['ready'];
        track: LitProviders['continuation']['track'];
        show(): void;
      };
    };
  };
  server: NonNullable<EditorAnalysisCoordinator['server']>;
}

/** Only development hosts running tests expose this additional API. */
export interface TestHost extends ExtensionApi {
  testing: {
    coordinator(): TestCoordinator;
    connection(): ServerConnection | undefined;
    manifestProbe?: typeof import('../../e2e/cem-startup-preload.js').runtimeWork;
    logger: ExtensionLogger;
    hover: LitProviders['hover'];
    colors: LitProviders['colors'];
  };
}

interface ProviderResults {
  'vscode.executeCompletionItemProvider': vscode.CompletionList;
  'vscode.executeDefinitionProvider': vscode.DefinitionLink[];
  'vscode.executeHoverProvider': vscode.Hover[];
  'vscode.executeDocumentColorProvider': vscode.ColorInformation[];
  'vscode.executeColorPresentationProvider': vscode.ColorPresentation[];
}

export function execute<K extends keyof ProviderResults>(
  command: K,
  ...args: unknown[]
): Thenable<ProviderResults[K]>;
export function execute<T = unknown>(
  command: string,
  ...args: unknown[]
): Thenable<T>;
export function execute(command: string, ...args: unknown[]) {
  return vscode.commands.executeCommand(command, ...args);
}
