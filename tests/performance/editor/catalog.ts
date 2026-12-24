import assert from 'node:assert/strict';
import {realpath, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import type {ExtensionAPI as NativeAPI} from 'typescript/vscode';
import * as vscode from 'vscode';
import {waitForWorkspaceWatcher} from '../../editor/workspace-watcher.js';
import {execute} from '../../../packages/vscode-extension/test/helpers/host-api.js';
import {
  checkHover,
  checkDefinition,
  savedProblems,
} from '../../editor/provider-checks.js';
import {
  consumers,
  counterFile,
  expectedProblems,
  replaceCounter,
} from '../../scenarios/catalog.js';
import type {
  DiscoveryCheckpoint,
  DiscoveryConnection,
} from './discovery-counters.js';
import {traceProviders, type ProviderLogger} from './performance.js';
import type {Sample} from '../statistics.js';

type Host = {
  orchestration: {idle(): Promise<void>};
  testing: {logger: ProviderLogger; connection(): DiscoveryConnection};
};

let trace: ReturnType<typeof traceProviders> | undefined;
const samples: Sample = {};
const work: Record<string, DiscoveryCheckpoint> = {};
const memory: Record<string, {heapUsed: number; rss: number}> = {};
const observe = Boolean(process.env.TS_API_TIMING_DIR);

async function waitForProblems(
  docs: vscode.TextDocument[],
  expected: string[],
  action: () => Promise<void>
) {
  const ready = Promise.withResolvers<number>();
  const subscription = vscode.languages.onDidChangeDiagnostics(() => {
    const end = performance.now();
    if (
      docs.length === consumers.length &&
      isDeepStrictEqual(savedProblems(docs), expected)
    )
      ready.resolve(end);
  });
  const timer = setTimeout(
    () =>
      ready.reject(
        new Error(
          'Missing current findings: ' + JSON.stringify(savedProblems(docs))
        )
      ),
    25000
  );
  try {
    const start = performance.now();
    const [end] = await Promise.all([ready.promise, action()]);
    return {elapsed: end - start, end};
  } finally {
    clearTimeout(timer);
    subscription.dispose();
  }
}

async function providers(
  doc: vscode.TextDocument,
  state: 'number' | 'string',
  count: number
) {
  const offset = doc.getText().indexOf('.count=');
  assert.ok(offset >= 0);
  const position = doc.positionAt(offset + 2);
  const target = state === 'number' ? 'count = 0;' : "count = '';";
  const hover: number[] = [];
  const definition: number[] = [];

  for (let i = 0; i <= count; i++) {
    const hoverDone =
      i > 0
        ? trace?.begin('hover.' + state, 'hover', doc, offset + 2)
        : undefined;
    const start = performance.now();
    const hovers = await execute(
      'vscode.executeHoverProvider',
      doc.uri,
      position
    );
    const hoverMs = performance.now() - start;
    checkHover(hovers, 'count', new RegExp('count: ' + state));
    hoverDone?.();
    const definitionDone =
      i > 0
        ? trace?.begin('definition.' + state, 'definition', doc, offset + 2)
        : undefined;
    const query = performance.now();
    const links = await execute(
      'vscode.executeDefinitionProvider',
      doc.uri,
      position
    );
    const definitionMs = performance.now() - query;
    await checkDefinition(links, 'count', counterFile, target);
    definitionDone?.();
    if (i > 0) {
      hover.push(hoverMs);
      definition.push(definitionMs);
    }
  }

  samples['hover.' + state] = hover;
  samples['definition.' + state] = definition;
}

async function typeProperty(doc: vscode.TextDocument, count: number) {
  await vscode.window.showTextDocument(doc);
  const original = doc.getText();
  const anchor = original.indexOf('html``;');
  assert.ok(anchor >= 0);
  const start = anchor + 'html`'.length;
  async function replace(from: number, to: number, text: string) {
    const edit = new vscode.WorkspaceEdit();
    edit.replace(
      doc.uri,
      new vscode.Range(doc.positionAt(from), doc.positionAt(to)),
      text
    );
    assert.ok(await vscode.workspace.applyEdit(edit));
  }

  const prefix = '<x-counter .co';
  await replace(start, start, prefix + '></x-counter>');
  const point = start + prefix.length;
  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    const insert = i % 2 === 0;
    const version = doc.version;
    const stamp = performance.now();
    await replace(point, point + (insert ? 0 : 1), insert ? 'u' : '');
    const finish = trace?.begin(
      'typeToCompletion',
      'completion',
      doc,
      point + Number(insert)
    );
    const result = await execute(
      'vscode.executeCompletionItemProvider',
      doc.uri,
      doc.positionAt(point + (insert ? 1 : 0))
    );
    const elapsed = performance.now() - stamp;
    assert.equal(doc.version, version + 1);
    const item = result.items.find(
      (candidate) =>
        candidate.label === 'count' && candidate.detail === 'string'
    );
    assert.ok(item, 'Missing current string completion for count');
    const range = item.range;
    assert.ok(range);
    assert.equal(
      doc.getText('replacing' in range ? range.replacing : range),
      insert ? 'cou' : 'co'
    );
    finish?.();
    times.push(elapsed);
  }

  samples.typeToCompletion = times;
  await vscode.commands.executeCommand('workbench.action.files.revert');
  assert.equal(doc.getText(), original);
  assert.equal(doc.isDirty, false);
}

export async function run() {
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  const native = vscode.extensions.getExtension<NativeAPI>(
    'TypeScriptTeam.native-preview'
  );
  const extension = vscode.extensions.getExtension<Host>(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  const {LIT_PERF_SDK, LIT_PERF_REPORT, LIT_PERF_REPEATS, LIT_PERF_LAUNCH} =
    process.env;
  assert.ok(folder && native && extension && LIT_PERF_SDK && LIT_PERF_REPORT);
  assert.equal(vscode.version, '1.140.0');
  assert.equal(native.packageJSON.version, '1.0.2');
  const count = Number(LIT_PERF_REPEATS);
  assert.ok(Number.isInteger(count) && count > 0 && count % 2 === 0);
  const api = await native.activate();
  const sessions: Parameters<
    Parameters<NativeAPI['onLanguageServerInitialized']>[0]
  >[0][] = [];
  const subscription = api.onLanguageServerInitialized((sdk) =>
    sessions.push(sdk)
  );

  function checkpoint(label: string) {
    if (!observe) return;
    const {heapUsed, rss} = process.memoryUsage();
    memory[label] = {heapUsed, rss};
    work[label] = extension!.exports.testing.connection().discoveryCheckpoint();
  }

  try {
    const docs: vscode.TextDocument[] = [];
    const first = await waitForProblems(
      docs,
      expectedProblems.number,
      async () => {
        for (const file of consumers) {
          const document = await vscode.workspace.openTextDocument(
            vscode.Uri.joinPath(folder, 'apps/catalog', file)
          );
          docs.push(document);
          await vscode.window.showTextDocument(document, {preview: false});
        }
      }
    );
    samples.openToProblems = [first.elapsed];
    samples.launchToProblems = [
      performance.timeOrigin + first.end - Number(LIT_PERF_LAUNCH),
    ];
    const host = extension.exports;
    await host.orchestration.idle();
    assert.deepEqual(savedProblems(docs), expectedProblems.number);
    const sdk = sessions.at(-1);
    assert.equal(sdk?.version, '7.1.0-beta');
    assert.ok(sdk.packageJsonPath);
    assert.equal(
      await realpath(sdk.packageJsonPath),
      await realpath(join(LIT_PERF_SDK, 'package.json'))
    );
    if (observe) trace = traceProviders(host.testing.logger);
    checkpoint('initial');
    await providers(docs[0], 'number', count);
    await host.orchestration.idle();
    if (observe) {
      // A warm query must not require a new publication to inspect work.
      assert.deepEqual(host.testing.connection().checksSinceCheckpoint(), []);
    }

    await waitForWorkspaceWatcher(dirname(join(folder.fsPath, counterFile)));
    await host.orchestration.idle();
    const versions = docs.map((doc) => doc.version);
    const update = await waitForProblems(
      docs,
      expectedProblems.string,
      async () => replaceCounter(folder.fsPath)
    );
    samples.diskToProblems = [update.elapsed];
    await host.orchestration.idle();
    assert.deepEqual(savedProblems(docs), expectedProblems.string);
    assert.deepEqual(
      docs.map((doc) => doc.version),
      versions
    );
    checkpoint('providersAndDisk');
    if (observe) {
      assert.deepEqual(
        [...new Set(work.providersAndDisk.checkedFiles)].sort(),
        ['selection-preview.ts', 'selection-total.ts']
      );
    }

    await providers(docs[0], 'string', count);
    await typeProperty(docs[0], count);
    await host.orchestration.idle();
    assert.deepEqual(savedProblems(docs), expectedProblems.string);
    checkpoint('typing');
    assert.equal(sessions.at(-1), sdk);
    assert.ok(sdk.isCurrent());
    await writeFile(
      LIT_PERF_REPORT,
      JSON.stringify({
        pid: process.pid,
        samples,
        providers: trace?.points,
        memory,
        work,
        vscode: vscode.version,
        nativePreview: native.packageJSON.version,
        sdk: sdk.version,
      })
    );
  } finally {
    subscription.dispose();
  }
}
