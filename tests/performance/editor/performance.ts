import assert from 'node:assert/strict';
import {realpath, writeFile} from 'node:fs/promises';
import {basename, join} from 'node:path';
import type * as vscode from 'vscode';

type Sdk = {version: string; packageJsonPath: string; isCurrent(): boolean};
type NativeApi = {
  onLanguageServerInitialized(listener: (sdk: Sdk) => void): vscode.Disposable;
};
type Host = {
  orchestration: {idle(): Promise<void>};
  testing: {logger: ProviderLogger};
};

export type ProviderLogger = {
  setLevel(level: 'debug'): void;
  debug(event: string, fields?: Readonly<Record<string, unknown>>): void;
};
type Kind = 'hover' | 'completion' | 'definition';
export type ProviderPoint = {
  operation: string;
  id: number;
  kind: Kind;
  file: string;
  version: number;
  offset: number;
  outcome: 'returned';
  waitingMs: number;
  executionMs: number;
};

// Each instrumented session owns a disposable host. Observe only the events
// emitted inside a verified command, never the controlled hold in the race suite.
export function traceProviders(logger: ProviderLogger) {
  logger.setLevel('debug');
  const entries: Readonly<Record<string, unknown>>[] = [];
  const points: ProviderPoint[] = [];
  const original = logger.debug.bind(logger);
  logger.debug = (event, fields) => {
    if (event === 'work.feature' && fields) entries.push(fields);
    original(event, fields);
  };
  function begin(
    operation: string,
    kind: Kind,
    document: Pick<vscode.TextDocument, 'fileName' | 'version'>,
    offset: number
  ) {
    const start = entries.length;
    const {fileName, version} = document;
    return () => {
      assert.equal(
        document.version,
        version,
        'Document changed during ' + operation
      );
      const matches = entries
        .slice(start)
        .filter(
          (e) =>
            e.file === fileName &&
            e.version === version &&
            e.offset === offset &&
            e.kind === kind
        );
      assert.equal(
        matches.length,
        1,
        'Missing or ambiguous provider evidence for ' + operation
      );
      const {id, outcome, waitingMs, executionMs, holdMs, results} = matches[0];
      assert.equal(outcome, 'returned', operation);
      assert.equal(holdMs, undefined, 'Artificial hold during ' + operation);
      assert.ok(typeof results === 'number' && results > 0);
      assert.ok(typeof id === 'number' && Number.isSafeInteger(id) && id > 0);
      assert.ok(
        typeof waitingMs === 'number' &&
          Number.isFinite(waitingMs) &&
          waitingMs >= 0
      );
      assert.ok(
        typeof executionMs === 'number' &&
          Number.isFinite(executionMs) &&
          executionMs >= 0
      );
      points.push({
        operation,
        id,
        kind,
        file: basename(fileName),
        version,
        offset,
        outcome,
        waitingMs,
        executionMs,
      });
    };
  }
  return {begin, points};
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  assert.ok(value, `Missing ${name}`);
  return value;
}

// Keep this driver loadable by the native extension host without a TS loader.
export async function providerSamples<T>(
  count: number,
  execute: () => PromiseLike<T | undefined>,
  check: (value: T) => void
) {
  const times = [];
  for (let i = 0; i <= count; i++) {
    const start = performance.now();
    const value = await execute();
    const elapsed = performance.now() - start;
    assert.ok(value);
    check(value);
    if (i > 0) times.push(elapsed);
  }
  return times;
}

const samples: Record<string, number[]> = {};
const memory: Record<string, {heapUsed: number; rss: number}> = {};
function checkpoint(name: string) {
  if (!process.env.TS_API_TIMING_DIR) return;
  const {heapUsed, rss} = process.memoryUsage();
  memory[name] = {heapUsed, rss};
}

// Subscribe before the action. Clearing the previous error is not completion.
export async function untilDiagnostic(
  uri: vscode.Uri,
  literal: string,
  action: () => Promise<unknown>,
  expected?: vscode.Range
) {
  const vscode = await import('vscode');
  const done = Promise.withResolvers<{
    error: vscode.Diagnostic;
    end: number;
    findings: vscode.Diagnostic[];
  }>();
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
    assert.ok(error.range.isEqual(expected ?? new vscode.Range(2, 23, 2, 28)));
    return {elapsed: end - start, end};
  } finally {
    clearTimeout(timer);
    subscription.dispose();
  }
}

export async function run() {
  const vscode = await import('vscode');
  const execute = vscode.commands.executeCommand;
  samples.launchToDriver = [
    performance.timeOrigin +
      performance.now() -
      Number(process.env.LIT_PERF_LAUNCH),
  ];
  const count = Number(process.env.LIT_PERF_REPEATS);
  const native = vscode.extensions.getExtension(
    'TypeScriptTeam.native-preview'
  );
  assert.ok(native);
  assert.equal(vscode.version, '1.140.0');
  assert.equal(native.packageJSON.version, '1.0.2');
  const events: Sdk[] = [];
  const nativeApi = (await native.activate()) as NativeApi;
  const subscription = nativeApi.onLanguageServerInitialized((sdk) =>
    events.push(sdk)
  );
  try {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
    assert.ok(folder);
    const file = vscode.Uri.joinPath(folder, 'app.ts');
    const config = vscode.workspace.getConfiguration('ts7LitAnalyzer');
    assert.equal(config.get('analysis.trigger'), 'onType');
    assert.equal(config.get('analysis.debounceMs'), 100);
    checkpoint('beforeOpen');
    let document: vscode.TextDocument | undefined;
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
      await realpath(join(requiredEnv('LIT_PERF_SDK'), 'package.json'))
    );
    checkpoint('firstProblems');

    assert.ok(document);
    const openedDocument = document;
    const trace = process.env.TS_API_TIMING_DIR
      ? traceProviders(
          vscode.extensions.getExtension<Host>(
            'ts7-lit-analyzer.ts7-lit-extension'
          )!.exports.testing.logger
        )
      : undefined;
    const position = new vscode.Position(2, 24);
    const cursor = document.positionAt(
      document.getText().lastIndexOf('.co') + 3
    );
    async function repeat<T>(
      name: Kind,
      command: string,
      at: vscode.Position,
      check: (value: T) => void
    ) {
      let warm = false;
      let finish: (() => void) | undefined;
      samples[name] = await providerSamples<T>(
        count,
        () => {
          if (warm)
            finish = trace?.begin(
              name,
              name,
              openedDocument,
              openedDocument.offsetAt(at)
            );
          return execute<T>(command, file, at);
        },
        (value) => {
          check(value);
          finish?.();
          warm = true;
        }
      );
    }

    await repeat<vscode.Hover[]>(
      'hover',
      'vscode.executeHoverProvider',
      position,
      (items) => {
        assert.ok(
          items.some(
            (h) =>
              h.range &&
              openedDocument.getText(h.range) === 'count' &&
              h.contents.some(
                (v) =>
                  typeof v !== 'string' && v.value.includes('count: number')
              )
          )
        );
      }
    );
    await repeat<vscode.LocationLink[]>(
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
    await repeat<vscode.CompletionList>(
      'completion',
      'vscode.executeCompletionItemProvider',
      cursor,
      (list) => {
        const item = list.items.find(
          (i) => i.label === 'count' && i.detail === 'number'
        );
        assert.ok(item);
        assert.equal(
          openedDocument.getText(
            item.range && 'replacing' in item.range
              ? item.range.replacing
              : item.range
          ),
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
    const hostExtension = vscode.extensions.getExtension(
      'ts7-lit-analyzer.ts7-lit-extension'
    );
    assert.ok(hostExtension);
    const host = hostExtension.exports as Host;
    await host.orchestration.idle();
    checkpoint('afterClose');
    await writeFile(
      requiredEnv('LIT_PERF_REPORT'),
      JSON.stringify({
        pid: process.pid,
        samples,
        providers: trace?.points,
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
