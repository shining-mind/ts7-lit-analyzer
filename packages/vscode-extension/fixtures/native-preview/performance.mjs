import assert from 'node:assert/strict';
import {realpath, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import * as vscode from 'vscode';

const execute = vscode.commands.executeCommand;
const samples = {};
const memory = {};
function checkpoint(name) {
  if (!process.env.TS_API_TIMING_DIR) return;
  const {heapUsed, rss} = process.memoryUsage();
  memory[name] = {heapUsed, rss};
}

// Subscribe before the action. Clearing the previous error is not completion.
export async function untilDiagnostic(
  uri,
  literal,
  action,
  expected = new vscode.Range(2, 23, 2, 28)
) {
  const done = Promise.withResolvers();
  const subscription = vscode.languages.onDidChangeDiagnostics((event) => {
    if (!event.uris.some((item) => item.fsPath === uri.fsPath)) return;
    const findings = vscode.languages
      .getDiagnostics(uri)
      .filter((d) => d.source === 'ts7-lit-analyzer');
    // The static .co completion probe can also have its own structural error.
    const errors = findings.filter(
      (item) => item.code !== 'no-expressionless-property-binding'
    );
    if (
      errors.length === 1 &&
      errors[0].message === `Type '"${literal}"' is not assignable to 'number'.`
    ) {
      done.resolve({error: errors[0], end: performance.now(), findings});
    }
  });
  const timer = setTimeout(
    () => done.reject(new Error('Missing fresh diagnostic for ' + literal)),
    20000
  );
  try {
    const start = performance.now();
    const [{error, end, findings}] = await Promise.all([
      done.promise,
      action(),
    ]);
    const other = findings.filter((item) => item !== error);
    assert.ok(other.length <= 1);
    if (other.length) {
      assert.equal(other[0].code, 'no-expressionless-property-binding');
      assert.equal(other[0].severity, vscode.DiagnosticSeverity.Error);
      assert.ok(other[0].range.isEqual(new vscode.Range(3, 23, 3, 25)));
    }
    assert.equal(error.code, 'no-incompatible-type-binding');
    assert.equal(error.severity, vscode.DiagnosticSeverity.Error);
    assert.ok(error.range.isEqual(expected));
    return {elapsed: end - start, end};
  } finally {
    clearTimeout(timer);
    subscription.dispose();
  }
}

export async function run() {
  samples.launchToDriver = [
    performance.timeOrigin +
      performance.now() -
      Number(process.env.LIT_PERF_LAUNCH),
  ];
  const count = Number(process.env.LIT_PERF_REPEATS);
  const native = vscode.extensions.getExtension(
    'TypeScriptTeam.native-preview'
  );
  assert.equal(vscode.version, '1.140.0');
  assert.equal(native.packageJSON.version, '1.0.2');
  const events = [];
  const subscription = (await native.activate()).onLanguageServerInitialized(
    (sdk) => events.push(sdk)
  );
  try {
    const folder = vscode.workspace.workspaceFolders[0].uri;
    const file = vscode.Uri.joinPath(folder, 'app.ts');
    const config = vscode.workspace.getConfiguration('ts7LitAnalyzer');
    assert.equal(config.get('analysis.trigger'), 'onType');
    assert.equal(config.get('analysis.debounceMs'), 100);
    checkpoint('beforeOpen');
    let document;
    const first = await untilDiagnostic(file, 'bad', async () => {
      document = await vscode.workspace.openTextDocument(file);
      await vscode.window.showTextDocument(document);
    });
    samples.openToProblems = [first.elapsed];
    samples.launchToProblems = [
      performance.timeOrigin + first.end - Number(process.env.LIT_PERF_LAUNCH),
    ];
    const sdk = events.at(-1);
    assert.equal(sdk?.version, '7.1.0-beta');
    assert.equal(
      await realpath(sdk.packageJsonPath),
      await realpath(join(process.env.LIT_PERF_SDK, 'package.json'))
    );
    checkpoint('firstProblems');

    const position = new vscode.Position(2, 24);
    const cursor = document.positionAt(
      document.getText().lastIndexOf('.co') + 3
    );
    async function repeat(name, command, at, check) {
      const times = [];
      for (let i = 0; i <= count; i++) {
        const start = performance.now();
        const value = await execute(command, file, at);
        const elapsed = performance.now() - start;
        check(value);
        if (i > 0) times.push(elapsed);
      }
      samples[name] = times;
    }

    await repeat('hover', 'vscode.executeHoverProvider', position, (items) => {
      assert.ok(
        items.some(
          (h) =>
            h.range &&
            document.getText(h.range) === 'count' &&
            h.contents.some((v) => v.value?.includes('count: number'))
        )
      );
    });
    await repeat(
      'definition',
      'vscode.executeDefinitionProvider',
      position,
      (items) => {
        assert.ok(
          items.some(
            (link) =>
              link.targetUri?.fsPath ===
                vscode.Uri.joinPath(folder, 'counter-element.ts').fsPath &&
              link.targetRange.start.line === 1
          )
        );
      }
    );
    await repeat(
      'completion',
      'vscode.executeCompletionItemProvider',
      cursor,
      (list) => {
        const item = list.items.find(
          (i) => i.label === 'count' && i.detail === 'number'
        );
        assert.ok(item);
        assert.equal(
          document.getText(item.range.replacing ?? item.range),
          'co'
        );
      }
    );
    checkpoint('warm');

    const index = document.getText().indexOf("'bad'");
    assert.ok(index >= 0);
    const range = new vscode.Range(
      document.positionAt(index),
      document.positionAt(index + 5)
    );
    samples.editToProblems = [];
    for (let i = 0; i <= count; i++) {
      const literal = i % 2 ? 'bad' : 'red';
      const edit = new vscode.WorkspaceEdit();
      edit.replace(file, range, "'" + literal + "'");
      const {elapsed} = await untilDiagnostic(file, literal, async () =>
        assert.ok(await vscode.workspace.applyEdit(edit))
      );
      if (i > 0) samples.editToProblems.push(elapsed);
    }
    checkpoint('afterEdits');
    assert.equal(events.at(-1), sdk);
    assert.ok(sdk.isCurrent());
    await execute('workbench.action.revertAndCloseActiveEditor');
    const host = vscode.extensions.getExtension(
      'ts7-lit-analyzer.ts7-lit-extension'
    ).exports;
    await host.orchestration.idle();
    checkpoint('afterClose');
    await writeFile(
      process.env.LIT_PERF_REPORT,
      JSON.stringify({
        pid: process.pid,
        samples,
        memory,
        vscode: vscode.version,
        nativePreview: native.packageJSON.version,
        sdk: sdk.version,
      })
    );
  } finally {
    subscription.dispose();
  }
}
