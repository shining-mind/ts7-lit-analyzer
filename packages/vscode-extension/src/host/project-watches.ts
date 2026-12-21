import {watch} from 'node:fs';
import {dirname, join} from 'node:path';
import {diskVersion, observedPaths} from './project-inputs.js';
import {
  RelativePattern,
  Uri,
  workspace,
  type Disposable,
  type FileSystemWatcher,
} from 'vscode';
import type {
  ServerProjectInputs,
  AnalyzerWork,
} from '@ts7-lit-analyzer/analyzer-core/server';

export interface InputSubscription extends Disposable {
  readonly inputs: ServerProjectInputs;
  readonly paths: ReturnType<typeof observedPaths>;
}

type Notify = (file: string, structural: boolean, directory?: string) => void;

/** Workspace events also cover files created outside the last program.
 * Non-recursive directory watches cover external dependencies and survive
 * atomic replacement of an individual file. */
export class ProjectWatches implements Disposable {
  private readonly root: FileSystemWatcher;
  private readonly direct = new Map<
    string,
    {owners: number; stamp?: string | undefined}
  >();
  private readonly directories = new Map<
    string,
    {watcher: Disposable; owners: number; local: boolean}
  >();
  private readonly notify: Notify;
  private disposed = false;

  constructor(notify: Notify) {
    this.notify = notify;
    this.root = this.watch('**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,json}');
  }

  private watch(pattern: string | RelativePattern, directory?: string) {
    const watcher = workspace.createFileSystemWatcher(pattern);
    const send = (uri: Uri, structural: boolean) => {
      if (!this.disposed && uri.scheme === 'file')
        this.send(uri.fsPath, structural, directory);
    };
    watcher.onDidChange((uri) => send(uri, false));
    watcher.onDidCreate((uri) => send(uri, true));
    watcher.onDidDelete((uri) => send(uri, true));
    return watcher;
  }

  private send(file: string, structural: boolean, directory?: string) {
    if (this.disposed) return;
    const input = this.direct.get(file);
    if (input) {
      // A file can be announced by both its directory and the workspace.
      // Compare only the actual event target, never stat a project on edit.
      const current = diskVersion(file);
      if (current && current === input.stamp) return;
      input.stamp = current;
    }
    this.notify(file, structural, directory);
  }

  private directory(dir: string, local: boolean): Disposable {
    const fallback = () => this.watch(new RelativePattern(dir, '*'), dir);
    if (!local) return fallback();
    try {
      // Workspace watchers can exclude or lose the first write to an
      // installed file. Subscribe synchronously to its containing directory
      // so that atomic replacement of a leaf also stays observable.
      const watcher = watch(dir, {persistent: false}, (kind, leaf) => {
        if (this.disposed) return;
        if (!leaf) {
          for (const file of this.direct.keys())
            if (dirname(file) === dir) this.send(file, true, dir);
        } else this.send(join(dir, leaf), kind === 'rename', dir);
      });
      let closed = false;
      let alternate: Disposable | undefined;
      watcher.once('error', () => {
        if (closed || this.disposed) return;
        watcher.close();
        alternate = fallback();
      });
      return {
        dispose() {
          closed = true;
          watcher.close();
          alternate?.dispose();
        },
      };
    } catch {
      // A missing directory or a host limit still gets VS Code observation.
      return fallback();
    }
  }

  /** A closed source can remain cached by Native Preview. Let VS Code
   * load its model without creating a tab, editing it or sending overlays. */
  async loadContributor(file: string): Promise<void> {
    if (
      this.disposed ||
      workspace.textDocuments.some((doc) => doc.fileName === file)
    )
      return;
    await workspace.openTextDocument(Uri.file(file));
  }

  retain(
    inputs: ServerProjectInputs,
    missing: Iterable<string>,
    prior?: ServerProjectInputs,
    work?: AnalyzerWork
  ): InputSubscription {
    const paths = observedPaths(inputs, prior, work);
    const directories = new Set<string>();
    const local = new Set<string>();
    const files = new Set<string>();
    if (!this.disposed) {
      if (inputs.configFileName) files.add(inputs.configFileName);
      for (const file of inputs.extendedConfigs) files.add(file);
      for (const file of inputs.configResolutionFiles ?? []) files.add(file);
      for (const file of inputs.metadataFiles ?? []) files.add(file);
      for (const file of files) {
        const target = paths.extra.observed.get(file);
        if (target) files.add(target);
        local.add(dirname(file));
        const active = this.direct.get(file) ?? {owners: 0};
        active.owners++;
        this.direct.set(file, active);
      }
      // Workspace excludes can hide inputs even in a linked package.
      for (const dir of paths.directories) directories.add(dir);
      for (const file of missing) directories.add(dirname(file));
      for (const reference of inputs.references) {
        directories.add(
          reference.endsWith('.json') ? dirname(reference) : reference
        );
      }
    }
    for (const dir of directories) {
      const previous = this.directories.get(dir);
      const entry = previous ?? {
        watcher: this.directory(dir, local.has(dir)),
        owners: 0,
        local: local.has(dir),
      };
      if (!entry.local && local.has(dir)) {
        const old = entry.watcher;
        entry.watcher = this.directory(dir, true);
        entry.local = true;
        old.dispose();
      }
      entry.owners++;
      this.directories.set(dir, entry);
    }
    return {
      inputs,
      paths,
      dispose: () => {
        for (const dir of directories) {
          const entry = this.directories.get(dir);
          if (entry && !--entry.owners) {
            entry.watcher.dispose();
            this.directories.delete(dir);
          }
        }
        directories.clear();
        for (const file of files) {
          const active = this.direct.get(file);
          if (active && !--active.owners) this.direct.delete(file);
        }
        files.clear();
      },
    };
  }

  dispose() {
    this.disposed = true;
    this.root.dispose();
    for (const entry of this.directories.values()) entry.watcher.dispose();
    this.directories.clear();
    this.direct.clear();
  }
}
