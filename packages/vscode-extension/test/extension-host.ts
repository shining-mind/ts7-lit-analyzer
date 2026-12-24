import {EventEmitter} from 'node:events';
import {resolve} from 'node:path';
import * as vscode from 'vscode';
import {parseCLI, startVitest, type PoolWorker} from 'vitest/node';
import {init, runBaseTests, setupEnvironment} from 'vitest/worker';

// A fork or thread would lose the editor API. Pass Vitest's worker messages
// within this process, keeping the same asynchronous copy boundary.
class ExtensionHostWorker extends EventEmitter implements PoolWorker {
  readonly name = 'extension-host';
  private readonly requests = new EventEmitter();

  async start() {
    init({
      on: (callback) => this.requests.on('message', callback),
      off: (callback) => this.requests.off('message', callback),
      post: (message) =>
        queueMicrotask(() => this.emit('message', structuredClone(message))),
      setup: setupEnvironment,
      runTests: (state, traces) => runBaseTests('run', state, traces),
      collectTests: (state, traces) => runBaseTests('collect', state, traces),
    });
  }

  deserialize(message: unknown) {
    return message;
  }

  send(message: unknown) {
    queueMicrotask(() =>
      this.requests.emit('message', structuredClone(message))
    );
  }

  async stop() {
    this.requests.removeAllListeners();
  }
}

// VS Code provides this module only to the extension host's loader. Re-export
// those same objects to Vite so documents, constructors and events keep identity.
const editorApi = {
  name: 'extension-host-api',
  resolveId(id: string) {
    return id === 'vscode' ? '\0extension-host-api' : undefined;
  },
  load(id: string) {
    if (id !== '\0extension-host-api') return;
    return Object.keys(vscode)
      .filter((name) => name !== 'default')
      .map(
        (name) => `export const ${name} = globalThis.__litEditorApi.${name};`
      )
      .join('\n');
  },
};

export async function run() {
  const {filter, options} = parseCLI([
    'vitest',
    ...JSON.parse(process.env.LIT_VITEST_ARGS ?? '[]'),
  ]);
  Object.defineProperty(globalThis, '__litEditorApi', {
    value: vscode,
    configurable: true,
  });
  try {
    const reports = process.env.LIT_JUNIT_DIR;
    if (reports) {
      options.reporters = [
        'default',
        [
          'junit',
          {
            outputFile: resolve(reports, 'extension-host.xml'),
            suiteNameTemplate: 'integration/{filename}',
            includeConsoleOutput: false,
          },
        ],
      ];
    }

    const context = await startVitest(
      filter,
      {
        ...options,
        restoreMocks: true,
        root: resolve(import.meta.dirname, '..'),
        config: false,
        watch: false,
        cache: false,
        fsModuleCache: false,
        include: ['src/test/**/*.test.ts'],
        exclude: ['**/*.unit.test.ts'],
        isolate: false,
        fileParallelism: false,
        maxWorkers: 1,
        testTimeout: 20000,
        hookTimeout: 20000,
        pool: {
          name: 'extension-host',
          createPoolWorker: () => new ExtensionHostWorker(),
        },
        disableConsoleIntercept: true,
      },
      {plugins: [editorApi]}
    );
    try {
      const modules = context.state.getTestModules();
      if (
        modules.some((mod) => mod.state() === 'failed') ||
        context.state.getUnhandledErrors().length
      ) {
        throw new Error('Extension integration tests failed');
      }
      if (
        !modules.some((mod) =>
          [...mod.children.allTests()].some(
            (test) => test.result().state === 'passed'
          )
        )
      ) {
        throw new Error(
          'No extension integration tests passed. Check the selection.'
        );
      }
    } finally {
      await context.close();
    }
  } finally {
    Reflect.deleteProperty(globalThis, '__litEditorApi');
  }
}
