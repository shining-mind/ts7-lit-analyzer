import * as vscode from 'vscode';
import {EventEmitter} from 'node:events';
import {init, runBaseTests, setupEnvironment} from 'vitest/worker';
import {execute} from './vitest.mjs';

class HostWorker extends EventEmitter {
  name = 'extension-host';
  requests = new EventEmitter();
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
  deserialize(message) {
    return message;
  }
  send(message) {
    queueMicrotask(() =>
      this.requests.emit('message', structuredClone(message))
    );
  }
  async stop() {}
}
export async function run() {
  console.log(
    'PROBE host',
    vscode.version,
    process.version,
    process.pid,
    vscode.workspace.workspaceFolders.map((f) => f.name)
  );
  globalThis.__probeApi = vscode;
  await execute(process.env.PROBE_MODE, JSON.parse(process.env.PROBE_FILES), {
    name: 'extension-host',
    createPoolWorker: () => new HostWorker(),
  });
}
