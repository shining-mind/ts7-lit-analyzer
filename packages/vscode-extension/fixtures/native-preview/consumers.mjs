import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {basename} from 'node:path';
import * as vscode from 'vscode';
import {open, until, findings} from './providers.mjs';

export async function run() {
  const count = Number(process.env.LIT_SELECTION);
  assert.ok(count === 1 || count === 4);
  const independent = await open('intervals/consumer.ts');
  const host = await vscode.extensions
    .getExtension('ts7-lit-analyzer.ts7-lit-extension')
    .activate();
  await until('independent resident', () => findings(independent).length);
  await host.orchestration.idle();
  const {coordinator, connection, logger} = host.testing;
  const owner = coordinator();
  const control = owner.runtimes.get(
    owner.associations.get(independent.uri.toString(true))
  );
  const server = connection();
  const output = owner.host.output;
  const work = [];
  const matrix = process.env.LIT_MATRIX === '1';
  const observe = matrix || !!process.env.TS_API_TIMING_DIR;
  const record = (event, file, gen) => work.push([event, basename(file), gen]);
  if (observe) {
    function before(object, key, callback) {
      const original = object[key];
      assert.equal(typeof original, 'function', 'Missing hook ' + key);
      object[key] = function (...args) {
        callback(...args);
        return original.apply(this, args);
      };
    }
    before(logger, 'debug', (event, fields) => {
      if (event === 'analysis.started')
        record(
          'start',
          fields.projectKey === control.association.key
            ? 'control'
            : 'selection'
        );
    });
    before(server, 'openProject', (_, files) => record('attempt', files[0]));
    before(server, 'refreshProject', (_, files) => record('attempt', files[0]));
    before(
      Object.getPrototypeOf(control.serverProject.templates),
      'checkFile',
      ({fileName}, view) => record('check', fileName, view.generation)
    );
    before(output, 'clear', (uris) => {
      for (const uri of uris) record('clear', uri);
    });
    const publish = output.publish.bind(output);
    output.publish = (results, versions, ...other) => {
      const outcome = publish(results, versions, ...other);
      const accepted = outcome === true || outcome.status === 'accepted';
      if (accepted)
        record('accepted', results[0].fileName, results[0].generation);
      return outcome;
    };
  }
  const docs = [];
  const dependency = vscode.Uri.joinPath(
    vscode.workspace.workspaceFolders[0].uri,
    'lib/element.ts'
  ).fsPath;
  const initial = await readFile(dependency, 'utf8');
  async function measure(type, action) {
    const ready = Promise.withResolvers();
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
  async function warm(type) {
    await host.orchestration.idle();
    if (matrix) work.length = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (const doc of docs.slice(0, 2)) {
        const pos = new vscode.Position(2, 18);
        const hover = await execute(
          'vscode.executeHoverProvider',
          doc.uri,
          pos
        );
        assert.ok(
          hover.some((item) =>
            item.contents.some((c) => c.value?.includes('count: ' + type))
          )
        );
        const links = await execute(
          'vscode.executeDefinitionProvider',
          doc.uri,
          pos
        );
        assert.ok(links.some((link) => link.targetUri?.fsPath === dependency));
        const list = await execute(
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
      }
    }
    await host.orchestration.idle();
    if (matrix) assert.deepEqual(work, [], 'extra work on warm view ' + type);
  }
  await warm(2);
  if (!matrix) {
    await writeFile(
      process.env.LIT_REPORT,
      JSON.stringify({pid: process.pid, first, edit, warm: work})
    );
    return;
  }
  const current = () =>
    coordinator().runtimes.get(
      coordinator().associations.get(docs[0].uri.toString(true))
    );
  const generation = () => current()?.serverProject?.current()?.generation;
  const prior = generation();
  const options = await execute(
    'vscode.executeCompletionItemProvider',
    docs[0].uri,
    new vscode.Position(4, 16)
  );
  assert.ok(
    options.items.some((item) => item.label === 'extra'),
    'late completion'
  );
  await host.orchestration.idle();
  assert.ok(generation() > prior, 'interactive enrichment');
  assert.equal(work.filter(([event]) => event === 'check').length, count);
  assert.equal(work.filter(([event]) => event === 'accepted').length, 1);
  await warm(2);
  const verifyControl = (events) => {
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
  async function configure(key, value) {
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
  for (const trigger of ['onType', 'onSave']) {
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
  const firstOwner = current().serverProject;
  await open('intervals/consumer.ts');
  await until('evicted', () => !current()?.serverProject);
  await open('item0.ts');
  await until(
    'readmitted',
    () =>
      current()?.serverProject &&
      current().serverProject !== firstOwner &&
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
