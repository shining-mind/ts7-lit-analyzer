import {constants, realpathSync, statSync, type BigIntStats} from 'node:fs';
import {open} from 'node:fs/promises';
import {basename, dirname, isAbsolute, join, relative, sep} from 'node:path';
import {workspace, type TextDocument} from 'vscode';
import {decodeMap} from './declaration-map.js';

export interface NavigationInput {
  path: string;
  file: string;
  stamp: string;
  version?: number;
  buffer?: WeakRef<TextDocument>;
}

function stamp(info: BigIntStats) {
  return [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs].join('/');
}

function inside(path: string, root: string) {
  const child = relative(root, path);
  return child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child);
}

function packageRoot(file: string) {
  let dir = dirname(file);
  for (
    let depth = 0;
    depth < 12 && dir !== dirname(dir) && basename(dir) !== 'node_modules';
    depth++
  ) {
    if (statSync(join(dir, 'package.json'), {throwIfNoEntry: false})?.isFile())
      return dir;
    dir = dirname(dir);
  }
  return;
}

// Resolve each file-backed editor once on acquisition and once again at
// delivery. Two aliases for one file cannot establish an authoritative text.
function buffers(documents: readonly TextDocument[]) {
  const editors = new Map<string, TextDocument | null>();
  for (const doc of documents) {
    if (doc.uri.scheme !== 'file' || doc.uri.authority || doc.isClosed)
      continue;
    try {
      const file = realpathSync.native(doc.uri.fsPath);
      editors.set(file, editors.has(file) ? null : doc);
    } catch {
      // Navigation requires an existing regular file.
    }
  }
  return editors;
}

function inspect(
  path: string,
  documents: ReturnType<typeof buffers>,
  roots?: readonly string[]
): NavigationInput {
  if (roots && !roots.some((root) => inside(path, root)))
    throw new Error('Outside navigation roots');
  const file = realpathSync.native(path);
  if (roots && !roots.some((root) => inside(file, root)))
    throw new Error('Unexpected symlink');
  const info = statSync(file, {bigint: true});
  if (!info.isFile()) throw new Error('Expected regular file');
  const doc = documents.get(file);
  if (doc === null) throw new Error('Ambiguous source buffer');
  return {
    path,
    file,
    stamp: stamp(info),
    ...(doc && {buffer: new WeakRef(doc), version: doc.version}),
  };
}

/** One request owns full texts and decoded maps. Only stamps and weak
 * references to live editors may outlive the request. */
export class NavigationFiles {
  private work:
    import('@ts7-lit-analyzer/analyzer-core/server').AnalyzerWork | undefined;
  account(work: import('@ts7-lit-analyzer/analyzer-core/server').AnalyzerWork) {
    this.work = work;
  }

  private remaining = 8 * 1024 * 1024;
  private readonly inputs = new Map<string, NavigationInput>();
  private readonly reads = new Map<string, Promise<string>>();
  private readonly maps = new Map<string, ReturnType<typeof decodeMap>>();
  private editors?: ReturnType<typeof buffers>;
  private readonly documents: () => readonly TextDocument[];

  constructor(documents = () => workspace.textDocuments) {
    this.documents = documents;
  }

  private buffers() {
    return (this.editors ??= buffers(this.documents()));
  }

  refreshBuffers() {
    if (this.editors) this.editors = buffers(this.documents());
  }

  declaration(path: string, text: string) {
    const input = inspect(path, this.buffers());
    if (input.buffer && input.buffer.deref()?.getText() !== text) return;
    return input;
  }

  roots(input: NavigationInput) {
    const roots: string[] = [];
    const directory = packageRoot(input.file);
    if (directory) roots.push(directory);
    for (const {uri} of workspace.workspaceFolders ?? []) {
      if (uri.scheme !== 'file' || uri.authority) continue;
      roots.push(uri.fsPath, realpathSync.native(uri.fsPath));
    }
    return roots;
  }

  input(path: string, roots: readonly string[]) {
    const input = inspect(path, this.buffers(), roots);
    const previous = this.inputs.get(input.file);
    if (previous && !this.current(previous)) throw new Error('Changed input');
    this.inputs.set(input.file, input);
    return input;
  }

  current(input: NavigationInput) {
    try {
      const latest = inspect(input.path, this.buffers());
      return (
        latest.file === input.file &&
        latest.stamp === input.stamp &&
        latest.version === input.version &&
        latest.buffer?.deref() === input.buffer?.deref()
      );
    } catch {
      return false;
    }
  }

  async read(input: NavigationInput, map = false) {
    const limit = map ? 1024 * 1024 : 2 * 1024 * 1024;
    let pending = this.reads.get(input.file);
    if (!pending) {
      if (this.reads.size >= 32) throw new Error('Too many navigation inputs');
      if (this.work) {
        const key = map ? 'mapReads' : 'sourceReads';
        this.work.counts[key] = (this.work.counts[key] ?? 0) + 1;
      }
      pending = this.readText(
        input.file,
        input,
        Math.min(limit, this.remaining)
      );
      this.reads.set(input.file, pending);
    }

    const text = await pending;
    if (Buffer.byteLength(text) > limit || !this.current(input))
      throw new Error('Invalid navigation input');
    return text;
  }

  private async readText(file: string, input: NavigationInput, limit: number) {
    const doc = input.buffer?.deref();
    if (doc) {
      if (doc.offsetAt(doc.lineAt(doc.lineCount - 1).range.end) > limit)
        throw new Error('Buffer too large');
      const text = doc.getText();
      const bytes = Buffer.byteLength(text);
      if (bytes > limit) throw new Error('Buffer too large');
      this.remaining -= bytes;
      return text;
    }

    const handle = await open(
      file,
      constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW
    );
    try {
      const info = await handle.stat({bigint: true});
      if (!info.isFile() || stamp(info) !== input.stamp || info.size > limit)
        throw new Error('Invalid file');
      const bytes = Number(info.size);
      this.remaining -= bytes;
      const buffer = Buffer.alloc(bytes);
      const {bytesRead} = await handle.read(buffer);
      if (bytesRead !== bytes) throw new Error('Incomplete file');
      return new TextDecoder('utf-8', {fatal: true}).decode(buffer);
    } finally {
      await handle.close();
    }
  }

  async map(input: NavigationInput) {
    if (!this.maps.has(input.file)) {
      this.maps.set(input.file, this.decode(await this.read(input, true)));
    }
    return this.maps.get(input.file);
  }

  private decode(text: string) {
    return decodeMap(text);
  }
}
