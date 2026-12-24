import assert from 'node:assert/strict';
import * as vscode from 'vscode';
import {ModuleKind, type API} from 'typescript/async';

type Snapshot = Awaited<
  ReturnType<API<true>['getCurrentLanguageServerSnapshot']>
>;
type Eventually = <T>(
  label: string,
  read: () => Promise<T | undefined>
) => Promise<T>;

export async function compareCanonicalReads(
  api: API<true>,
  document: vscode.TextDocument,
  eventually: Eventually
) {
  const name = document.fileName;
  const dependency = vscode.Uri.joinPath(
    vscode.workspace.workspaceFolders![0].uri,
    'unopened.ts'
  );
  let base: Snapshot | undefined;

  async function inspect(snapshot: Snapshot) {
    const project = await snapshot.getDefaultProjectForFile(name);
    if (!project?.configFileName) {
      return;
    }

    const {program} = project;
    const files = (await program.getSourceFileNames()).toSorted();
    const before = await api.getTimingInfo();
    const consumer = await program.getSourceFile(name);
    const imported = files.some((file) => file === dependency.fsPath)
      ? await program.getSourceFile(dependency.fsPath)
      : undefined;
    const after = await api.getTimingInfo();
    assert.ok(after.enabled);
    const resolution = await program.getResolvedModule(
      name,
      './unopened.js',
      ModuleKind.CommonJS
    );
    return {
      evidence: {
        files,
        text: consumer?.text,
        imported: imported?.text,
        resolved: resolution?.resolvedFileName,
      },
      sourceRequests:
        after.totals.sourceFilesFetched - before.totals.sourceFilesFetched,
    };
  }

  async function verify(
    label: string,
    expected: string | undefined,
    notify?: () => Promise<void>
  ) {
    let lastNotification = 0;
    const independent = await eventually(label, async () => {
      if (notify && Date.now() - lastNotification > 1000) {
        await notify();
        lastNotification = Date.now();
      }
      const current = await api.getCurrentLanguageServerSnapshot();
      try {
        const sample = await inspect(current);
        if (
          sample?.evidence.text === document.getText() &&
          sample.evidence.imported === expected
        ) {
          return sample;
        }
        return undefined;
      } finally {
        await current.dispose();
        assert.ok(current.isDisposed());
      }
    });

    assert.equal(
      independent.evidence.resolved,
      expected ? dependency.fsPath : undefined
    );
    const next = await api.getCurrentLanguageServerSnapshot(undefined, base);
    try {
      const withBase = await inspect(next);
      assert.ok(withBase);
      assert.deepEqual(withBase.evidence, independent.evidence);
      console.log(
        'Canonical reads',
        label,
        independent.sourceRequests,
        withBase.sourceRequests
      );
    } catch (error) {
      await next.dispose();
      throw error;
    }

    if (base) {
      await base.dispose();
      assert.ok(base.isDisposed());
    }

    base = next;
    const final = await inspect(next);
    assert.ok(final);
    assert.equal(final.evidence.text, document.getText());
  }

  async function edit(text: string) {
    const change = new vscode.WorkspaceEdit();
    change.replace(
      document.uri,
      new vscode.Range(
        document.positionAt(0),
        document.positionAt(document.getText().length)
      ),
      text
    );
    assert.ok(await vscode.workspace.applyEdit(change));
  }

  try {
    const original = 'export const original = true;';
    await verify('initial', original);
    await verify('no-op', original);
    await edit(document.getText().replace('= 1', '= 2'));
    await verify('buffer edit', original);
    const changed = 'export const original = false;';
    const config = vscode.Uri.joinPath(
      vscode.workspace.workspaceFolders![0].uri,
      'tsconfig.json'
    );
    const cfg = await vscode.workspace.openTextDocument(config);
    const settings = JSON.parse(cfg.getText());
    // File watchers may still be starting. Repeat the workspace notification
    // until an independent canonical read confirms the unopened edit.
    await verify('unopened edit', changed, async () => {
      const update = new vscode.WorkspaceEdit();
      update.createFile(dependency, {
        overwrite: true,
        contents: Buffer.from(changed),
      });
      settings.compilerOptions.noUnusedLocals =
        !settings.compilerOptions.noUnusedLocals;
      update.replace(
        config,
        new vscode.Range(
          cfg.positionAt(0),
          cfg.positionAt(cfg.getText().length)
        ),
        JSON.stringify(settings)
      );
      assert.ok(await vscode.workspace.applyEdit(update));
      assert.ok(await cfg.save());
      assert.equal(
        (await vscode.workspace.fs.readFile(dependency)).toString(),
        changed
      );
      assert.ok(
        !vscode.workspace.textDocuments.some(
          (file) => file.fileName === dependency.fsPath
        )
      );
    });
    await edit('export const version = 2;');
    await verify('removed import', undefined);
  } finally {
    await base?.dispose();
    await vscode.commands.executeCommand(
      'workbench.action.revertAndCloseActiveEditor'
    );
  }
}
