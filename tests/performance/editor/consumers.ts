import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {traceProviders, type ProviderLogger} from './performance.js';
import {basename} from 'node:path';
import * as vscode from 'vscode';
import {waitForWorkspaceWatcher} from '../../editor/workspace-watcher.js';
import {
  open,
  until,
  findings,
} from '../../../packages/vscode-extension/e2e/providers.js';

import type {TemplateAnalysisResult} from '../../../packages/analyzer-core/dist/index.js';
import type {
  ServerConnection,
  ServerProject,
} from '../../../packages/analyzer-core/dist/server/connection.js';

type WorkEntry = [event: string, file: string, generation: number | undefined];
type ProbeRuntime = {
  association: {key: string};
  serverProject: ServerProject | undefined;
};
type CoordinatorSettings = {
  trigger: 'onType' | 'onSave';
  maxResidentProjects: number;
};
type PublicationOutcome = boolean | {status: string};
type ProbeCoordinator = {
  runtimes: Map<string, ProbeRuntime>;
  associations: Map<string, string>;
  host: {
    output: {
      publish(
        results: readonly TemplateAnalysisResult[],
        ...args: unknown[]
      ): PublicationOutcome;
    };
  };
  settings: CoordinatorSettings;
};
type ProbeHost = {
  orchestration: {idle(): Promise<void>};
  testing: {
    coordinator(): ProbeCoordinator;
    connection(): ServerConnection | undefined;
    logger: ProviderLogger;
  };
};

export async function run() {
  const count = Number(process.env.LIT_SELECTION);
  assert.ok(count === 1 || count === 4);
  await waitForWorkspaceWatcher();
  const independent = await open('intervals/consumer.ts');
  const extension = vscode.extensions.getExtension<ProbeHost>(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  assert.ok(extension);
  const host = await extension.activate();
  await until('independent resident', () => findings(independent).length);
  await host.orchestration.idle();
  const {coordinator, connection, logger} = host.testing;
  const owner = coordinator();
  const controlKey = owner.associations.get(independent.uri.toString(true));
  assert.ok(controlKey);
  const control = owner.runtimes.get(controlKey);
  assert.ok(control?.serverProject);
  const server = connection();
  assert.ok(server);
  const output = owner.host.output;
  const work: WorkEntry[] = [];
  const matrix = process.env.LIT_MATRIX === '1';
  const observe = matrix || !!process.env.TS_API_TIMING_DIR;
  const record = (event: string, file: string, gen?: number) =>
    work.push([event, basename(file), gen]);
  if (observe) {
    function before(
      object: object,
      key: string,
      callback: (...args: unknown[]) => void
    ) {
      const original: unknown = Reflect.get(object, key);
      assert.ok(typeof original === 'function', 'Missing hook ' + key);
      Reflect.set(object, key, function (this: unknown, ...args: unknown[]) {
        callback(...args);
        return Reflect.apply(original, this, args);
      });
    }
    before(logger, 'debug', (event, value) => {
      const fields = value as {projectKey: string};
      if (event === 'analysis.started')
        record(
          'start',
          fields.projectKey === control.association.key
            ? 'control'
            : 'selection'
        );
    });
    before(server, 'openProject', (_, files) =>
      record('attempt', (files as string[])[0])
    );
    before(server, 'refreshProject', (_, files) =>
      record('attempt', (files as string[])[0])
    );
    before(
      Object.getPrototypeOf(control.serverProject.templates),
      'checkFile',
      (file, view) =>
        record(
          'check',
          (file as {fileName: string}).fileName,
          (view as {generation: number}).generation
        )
    );
    before(output, 'clear', (uris) => {
      for (const uri of uris as Iterable<string>) record('clear', uri);
    });
    const publish = output.publish.bind(output);
    output.publish = (results, versions, ...other) => {
      const outcome = publish(results, versions, ...other);
      const accepted =
        outcome === true ||
        (typeof outcome === 'object' && outcome.status === 'accepted');
      if (accepted)
        record('accepted', results[0].fileName, results[0].generation);
      return outcome;
    };
  }
  const docs: vscode.TextDocument[] = [];
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  const dependency = vscode.Uri.joinPath(folder.uri, 'lib/element.ts').fsPath;
  const initial = await readFile(dependency, 'utf8');
  async function measure(type: number, action: () => Promise<unknown>) {
    const ready = Promise.withResolvers<number>();
    const listener = vscode.languages.onDidChangeDiagnostics(() => {
      if (
        docs.length === count &&
        docs.every(
          (doc, index) =>
            doc.version === 1 &&
            findings(doc).some(
              (item) =>
                item.code === 'no-incompatible-type-binding' &&
                item.severity === vscode.DiagnosticSeverity.Error &&
                item.range.isEqual(new vscode.Range(2, 16, 2, 21)) &&
                item.message ===
                  `Type '"bad${index}"' is not assignable to '${type}'.`
            )
        )
      ) {
        ready.resolve(performance.now());
      }
    });
    const timer = setTimeout(
      () => ready.reject(new Error(JSON.stringify(docs.map(findings)))),
      18000
    );
    try {
      const start = performance.now();
      await action();
      const elapsed = (await ready.promise) - start;
      await host.orchestration.idle();
      return {elapsed, work: work.splice(0)};
    } finally {
      clearTimeout(timer);
      listener.dispose();
    }
  }
  const first = await measure(1, async () => {
    for (let index = 0; index < count; index++) {
      docs.push(await open(`item${index}.ts`));
    }
  });
  const edit = await measure(2, () =>
    writeFile(dependency, initial.replaceAll('count: 1', 'count: 2'), {
      flag: 'r+',
    })
  );
  const execute = vscode.commands.executeCommand;
  const trace = observe && !matrix ? traceProviders(logger) : undefined;
  async function warm(type: number) {
    await host.orchestration.idle();
    if (matrix) work.length = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (const doc of docs.slice(0, 2)) {
        const pos = new vscode.Position(2, 18);
        const hoverDone = trace?.begin(
          'hover',
          'hover',
          doc,
          doc.offsetAt(pos)
        );
        const hover = await execute<vscode.Hover[]>(
          'vscode.executeHoverProvider',
          doc.uri,
          pos
        );
        assert.ok(
          hover.some((item) =>
            item.contents.some(
              (c) =>
                typeof c !== 'string' && c.value?.includes('count: ' + type)
            )
          )
        );
        hoverDone?.();
        const definitionDone = trace?.begin(
          'definition',
          'definition',
          doc,
          doc.offsetAt(pos)
        );
        const links = await execute<vscode.LocationLink[]>(
          'vscode.executeDefinitionProvider',
          doc.uri,
          pos
        );
        assert.ok(links.some((link) => link.targetUri?.fsPath === dependency));
        definitionDone?.();
        const completionDone = trace?.begin(
          'completion',
          'completion',
          doc,
          doc.offsetAt(new vscode.Position(3, 18))
        );
        const list = await execute<vscode.CompletionList>(
          'vscode.executeCompletionItemProvider',
          doc.uri,
          new vscode.Position(3, 18)
        );
        assert.ok(
          list.items.some(
            (item) =>
              item.label === 'count' &&
              (!matrix || item.detail === String(type))
          )
        );
        completionDone?.();
      }
    }
    await host.orchestration.idle();
    if (matrix) assert.deepEqual(work, [], 'extra work on warm view ' + type);
  }
  await warm(2);
  if (!matrix) {
    assert.ok(process.env.LIT_REPORT);
    await writeFile(
      process.env.LIT_REPORT,
      JSON.stringify({
        pid: process.pid,
        first,
        edit,
        warm: work,
        providers: trace?.points,
      })
    );
    return;
  }
  const current = () => {
    const coordinatorState = coordinator();
    const key = coordinatorState.associations.get(docs[0].uri.toString(true));
    return key === undefined ? undefined : coordinatorState.runtimes.get(key);
  };
  const generation = () => current()?.serverProject?.current()?.generation;
  const prior = generation();
  const options = await execute<vscode.CompletionList>(
    'vscode.executeCompletionItemProvider',
    docs[0].uri,
    new vscode.Position(4, 16)
  );
  assert.ok(
    options.items.some((item) => item.label === 'extra'),
    'late completion'
  );
  await host.orchestration.idle();
  const next = generation();
  assert.ok(
    next !== undefined && prior !== undefined && next > prior,
    'interactive enrichment'
  );
  assert.equal(work.filter(([event]) => event === 'check').length, count);
  assert.equal(work.filter(([event]) => event === 'accepted').length, 1);
  await warm(2);
  const verifyControl = (events: WorkEntry[]) => {
    assert.deepEqual(
      events.filter(([, file]) => file === 'control' || file === 'consumer.ts'),
      []
    );
    assert.ok(findings(independent).length);
  };
  verifyControl(edit.work);
  const reversal = await measure(1, () =>
    writeFile(dependency, initial, {flag: 'r+'})
  );
  verifyControl(reversal.work);
  await warm(1);
  async function configure<K extends keyof CoordinatorSettings>(
    key: K,
    value: CoordinatorSettings[K]
  ) {
    await vscode.workspace
      .getConfiguration('ts7LitAnalyzer')
      .update('analysis.' + key, value, vscode.ConfigurationTarget.Workspace);
    await until(key, () => coordinator().settings[key] === value);
    await host.orchestration.idle();
    await until('fresh Problems', () =>
      docs.every((doc) =>
        findings(doc).some((item) => item.message.endsWith("to '1'."))
      )
    );
  }
  for (const trigger of ['onType', 'onSave'] as const) {
    await configure('trigger', trigger);
    await warm(1);
    const lib = await open('lib/element.ts', vscode.ViewColumn.Two);
    await host.orchestration.idle();
    work.length = 0;
    for (const type of [2, 1]) {
      const changed = await measure(type, async () => {
        const change = new vscode.WorkspaceEdit();
        change.replace(
          lib.uri,
          new vscode.Range(
            lib.positionAt(0),
            lib.positionAt(lib.getText().length)
          ),
          initial.replaceAll('count: 1', 'count: ' + type)
        );
        assert.ok(await vscode.workspace.applyEdit(change));
        if (trigger === 'onSave') {
          await until('deferred Problems', () =>
            docs.every((doc) => !findings(doc).length)
          );
          assert.ok(await lib.save());
        }
      });
      verifyControl(changed.work);
      await warm(type);
    }
    await execute('workbench.action.revertAndCloseActiveEditor');
    await host.orchestration.idle();
  }
  await open('item0.ts');
  await configure('maxResidentProjects', 1);
  const firstOwner = current()?.serverProject;
  assert.ok(firstOwner);
  await open('intervals/consumer.ts');
  await until('evicted', () => !current()?.serverProject);
  await open('item0.ts');
  await until(
    'readmitted',
    () =>
      current()?.serverProject &&
      current()?.serverProject !== firstOwner &&
      docs.every((doc) => findings(doc).length)
  );
  await warm(1);
  const previous = connection();
  await execute('typescript.native-preview.restart');
  await until(
    'restarted',
    () =>
      connection() &&
      connection() !== previous &&
      docs.every((doc) => findings(doc).length)
  );
  await warm(1);
  console.log('Verified warm providers across transitions', count);
}
