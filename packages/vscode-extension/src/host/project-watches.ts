import {dirname} from 'node:path';
import {
  RelativePattern,
  Uri,
  workspace,
  type Disposable,
  type FileSystemWatcher,
} from 'vscode';
import type {ServerProjectInputs} from '@ts7-lit-analyzer/analyzer-core/server';

type Notify = (file: string, structural: boolean) => void;

/** Workspace events also cover files created outside the last program.
 * Non-recursive directory watches cover external dependencies and survive
 * atomic replacement of an individual file. */
export class ProjectWatches implements Disposable {
  private readonly root: FileSystemWatcher;
  private readonly directories = new Map<
    string,
    {watcher: FileSystemWatcher; owners: number}
  >();
  private readonly notify: Notify;
  private disposed = false;

  constructor(notify: Notify) {
    this.notify = notify;
    this.root = this.watch('**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,json}');
  }

  private watch(pattern: string | RelativePattern) {
    const watcher = workspace.createFileSystemWatcher(pattern);
    const send = (uri: Uri, structural: boolean) => {
      if (!this.disposed && uri.scheme === 'file')
        this.notify(uri.fsPath, structural);
    };
    watcher.onDidChange((uri) => send(uri, false));
    watcher.onDidCreate((uri) => send(uri, true));
    watcher.onDidDelete((uri) => send(uri, true));
    return watcher;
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

  retain(inputs: ServerProjectInputs, missing: Iterable<string>): Disposable {
    const directories = new Set<string>();
    if (!this.disposed) {
      const paths = [
        ...inputs.sources,
        ...inputs.roots,
        ...inputs.extendedConfigs,
        ...missing,
      ];
      if (inputs.configFileName) {
        paths.push(inputs.configFileName);
      }
      const parents = new Set(paths.map(dirname));
      for (const reference of inputs.references) {
        parents.add(
          reference.endsWith('.json') ? dirname(reference) : reference
        );
      }

      for (const dir of parents) {
        if (
          /[\\/]node_modules([\\/]|$)/i.test(dir) ||
          !workspace.getWorkspaceFolder(Uri.file(dir))
        ) {
          directories.add(dir);
        }
      }
    }
    for (const dir of directories) {
      const entry = this.directories.get(dir) ?? {
        watcher: this.watch(new RelativePattern(dir, '*')),
        owners: 0,
      };
      entry.owners++;
      this.directories.set(dir, entry);
    }
    return {
      dispose: () => {
        for (const dir of directories) {
          const entry = this.directories.get(dir);
          if (entry && !--entry.owners) {
            entry.watcher.dispose();
            this.directories.delete(dir);
          }
        }
        directories.clear();
      },
    };
  }

  dispose() {
    this.disposed = true;
    this.root.dispose();
    for (const entry of this.directories.values()) entry.watcher.dispose();
    this.directories.clear();
  }
}
