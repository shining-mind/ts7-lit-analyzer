// Probe only. Model file paths, inert subscriptions and value objects.
// No editor, model lifecycle, provider registration, or diagnostic publication.
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

export class Uri {
  constructor(scheme, path) {
    this.scheme = scheme;
    this.path = this.fsPath = path;
  }
  static file(path) {
    return new Uri('file', path);
  }
  static parse(value) {
    const url = new URL(value);
    return new Uri(url.protocol.slice(0, -1), decodeURIComponent(url.pathname));
  }
  static joinPath(uri, ...parts) {
    return Uri.file(join(uri.fsPath, ...parts));
  }
  with({scheme}) {
    return new Uri(scheme, this.path);
  }
  toString(raw) {
    const path = raw ? this.path : pathToFileURL(this.path).pathname;
    return this.scheme + ':' + (this.scheme === 'file' ? '//' : '') + path;
  }
}
export class Position {
  constructor(line, character) {
    this.line = line;
    this.character = character;
  }
}
export class Range {
  constructor(a, b, c, d) {
    this.start = typeof a === 'number' ? new Position(a, b) : a;
    this.end = typeof a === 'number' ? new Position(c, d) : b;
  }
}
export class EventEmitter {
  listeners = new Set();
  event = (fn) => {
    this.listeners.add(fn);
    return {dispose: () => this.listeners.delete(fn)};
  };
  fire(value) {
    for (const fn of this.listeners) fn(value);
  }
  dispose() {
    this.listeners.clear();
  }
}
const subscribe = () => ({dispose() {}});
export class RelativePattern {}
const folders = ['app', 'lib', 'second', 'inferred'].map((name) => ({
  name,
  uri: Uri.file(join(process.env.PROBE_WORKSPACE, name)),
}));
export const workspace = {
  workspaceFolders: folders,
  textDocuments: [],
  isTrusted: true,
  getWorkspaceFolder: (uri) =>
    folders.find((f) => uri.fsPath.startsWith(f.uri.fsPath + '/')),
  findFiles: async () =>
    folders
      .map((f) => Uri.joinPath(f.uri, 'tsconfig.json'))
      .filter((uri) => existsSync(uri.fsPath)),
  onDidOpenTextDocument: subscribe,
  onDidCloseTextDocument: subscribe,
  onDidChangeTextDocument: subscribe,
  onDidSaveTextDocument: subscribe,
  createFileSystemWatcher: () => ({
    onDidCreate: subscribe,
    onDidChange: subscribe,
    onDidDelete: subscribe,
    dispose() {},
  }),
};
export const window = {
  activeTextEditor: undefined,
  visibleTextEditors: [],
  tabGroups: {all: [], onDidChangeTabs: subscribe},
  onDidChangeActiveTextEditor: subscribe,
};
export const CompletionItemKind = {
  Property: 1,
  Class: 2,
  Event: 3,
  Field: 4,
  EnumMember: 5,
  Value: 6,
};
