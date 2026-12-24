import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readdir, readFile, writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import * as vscode from 'vscode';
import {activeSDK} from './active-sdk.mjs';
import {acceptedEdits, editCount} from './work.mjs';

const mode = process.env.PERF_MODE;
const now = () => performance.now();
const total = editCount(process.env.PERF_EDITS, true);
const optional = [];
const series = {
  existing: (i) => './catalog/item-' + (5 * i + 5) + '.js',
  added: (i) => '../optional/' + optional[i],
  missing: (i) => './not-present-' + i + '.js',
};

// Read numeric counters only. Keep the Extension Host and its descendants.
// ps can round to whole seconds. A missing reading is not a zero.
function cpu() {
  const reading = spawnSync('/bin/ps', ['-axo', 'pid=,ppid=,time='], {
    encoding: 'utf8',
    timeout: 2000,
  });
  if (reading.status !== 0) {
    console.log(
      'CpuStatus',
      reading.status,
      reading.error?.code,
      reading.stderr?.slice(0, 120)
    );
    return;
  }
  const entries = reading.stdout
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/));
  const selected = new Set([String(process.pid)]);
  for (const pid of selected)
    for (const [id, parent] of entries)
      if (parent === pid && id !== String(reading.pid)) selected.add(id);
  const counters = new Map();
  for (const [id, , time] of entries) {
    if (!selected.has(id)) continue;
    if (!/^([0-9]+:){1,2}\d+(\.\d+)?$/.test(time)) {
      console.log('CpuStatus', 'format', time);
      return;
    }
    counters.set(
      id,
      time
        .split(':')
        .reduce((seconds, next) => seconds * 60 + Number(next), 0) * 1000
    );
  }
  return counters;
}
function elapsedCPU(before, after) {
  if (!before?.size || !after || before.size !== after.size) return null;
  let ms = 0;
  for (const [id, reading] of before) {
    if (!after.has(id) || after.get(id) < reading) return null;
    ms += after.get(id) - reading;
  }
  return {ms: Math.round(ms), processes: before.size};
}
async function edit(doc, end, replacement) {
  const before = doc.version;
  const changes = new vscode.WorkspaceEdit();
  changes.replace(
    doc.uri,
    new vscode.Range(doc.positionAt(0), doc.positionAt(end)),
    replacement
  );
  assert.ok(await vscode.workspace.applyEdit(changes));
  assert.equal(doc.version, before + 1);
}
function marker(doc) {
  if (mode === 'control') {
    const line = doc.positionAt(
      doc.getText().indexOf('const counterCheck')
    ).line;
    return vscode.languages
      .getDiagnostics(doc.uri)
      .find(
        (entry) =>
          entry.range.start.line === line &&
          (entry.code?.value ?? entry.code) === 2322
      );
  }
  const line = doc.positionAt(doc.getText().indexOf('<x-gauge')).line;
  return vscode.languages
    .getDiagnostics(doc.uri)
    .find(
      (entry) =>
        entry.range.start.line === line &&
        entry.source?.includes('lit') &&
        entry.message.includes('bad')
    );
}
async function waitForMarker(doc) {
  const deadline = now() + 18000;
  while (now() < deadline) {
    const item = marker(doc);
    if (item) return;
    await delay(50);
  }
  throw new Error(
    'Missing marker diagnostic ' +
      mode +
      ' ' +
      JSON.stringify(
        vscode.languages
          .getDiagnostics(doc.uri)
          .map((entry) => [
            entry.source,
            entry.range.start.line,
            entry.message.slice(0, 100),
          ])
      )
  );
}

async function measure(doc, interval, kind, logs) {
  const samples = [];
  let active;
  const changes = vscode.languages.onDidChangeDiagnostics((event) => {
    if (
      !active ||
      active.latency !== undefined ||
      !event.uris.some((uri) => uri.fsPath === doc.fileName)
    )
      return;
    if (doc.version === active.version && marker(doc))
      active.latency = now() - active.start;
  });
  let count = 0;
  logs.length = 0;
  const begin = cpu();
  const host = process.cpuUsage();
  const started = now();
  let tick = started;
  let longest = 0;
  const timer = setInterval(() => {
    const next = now();
    longest = Math.max(longest, next - tick);
    tick = next;
  }, 10);
  try {
    for (let i = 0; i < total; i++) {
      const target = started + interval * i;
      if (now() < target) await delay(target - now());
      const inserted = "import '" + series[kind](i) + "';\n";
      const sample = {version: doc.version + 1, start: now()};
      active = sample;
      samples.push(sample);
      await edit(doc, 0, inserted);
      sample.apply = now() - sample.start;
      count += inserted.length;
    }
    const duration = interval * total;
    await delay(Math.max(0, started + duration - now()));
    const end = now();
    clearInterval(timer);
    longest = Math.max(longest, end - tick);
    const usage = process.cpuUsage(host);
    const tree = elapsedCPU(begin, cpu());
    // CPU and the timer gap cover the six fixed slots. The last marker
    // can arrive later. Do not count it as a timely delivery then.
    await waitForMarker(doc);
    const result = {
      interval,
      kind,
      elapsed: end - started,
      tree,
      hostMs: (usage.user + usage.system) / 1000,
      longest,
      edits: samples.map(({version, start, latency, apply}, i) => ({
        version,
        at: start - started,
        apply,
        latency: latency ?? null,
        inSlot:
          latency !== undefined &&
          latency < interval &&
          start + latency < (samples[i + 1]?.start ?? end),
      })),
      work: logs.filter((row) => row.event === 'work.analysis'),
      events: logs.filter((row) => row.event !== 'work.analysis'),
    };
    console.log(
      'ImportTrial',
      mode,
      kind,
      interval,
      result.edits.map((edit) => edit.latency?.toFixed(0)),
      tree?.ms
    );
    return result;
  } finally {
    changes.dispose();
    clearInterval(timer);
    await edit(doc, count, '');
    await waitForMarker(doc);
    await delay(750);
  }
}
function checkWork(trial) {
  const {kind, work, edits, events} = trial;
  const added = kind === 'added';
  assert.equal(work.length, total, kind + ' analyses');
  for (const [i, entry] of acceptedEdits(edits, events, work).entries()) {
    const {counts} = entry;
    const message = kind + ' ' + JSON.stringify(entry);
    assert.equal(counts.resolutionChecks, added ? 2 : 1, message);
    // Only the first new file introduces a previously unseen importing
    // directory. The five following files share its search for Lit.
    if (added && i === 0) assert.ok(counts.packageProbes > 0, message);
    else assert.equal(counts.packageProbes, 0, message);
    assert.equal(counts.metadataChecks, added ? 3 : 2, message);
    assert.equal(counts.strategyFiles, Number(added), message);
    assert.equal(counts.checkedFiles, 1, message);
    assert.deepEqual(
      entry.checked,
      ['apps/playground/search/src/filters.ts'],
      message
    );
    for (const key of [
      'classCollections',
      'dependencyParses',
      'referenceResolutions',
      'referenceFiles',
    ]) {
      assert.equal(counts[key], 0, message);
    }
    assert.ok(counts.sourceFiles <= 8 && counts.graphModules <= 12, message);
  }
}

export async function run() {
  const folder = vscode.Uri.joinPath(
    vscode.workspace.workspaceFolders[0].uri,
    'apps/playground/search/optional'
  );
  optional.push(
    ...(await readdir(folder.fsPath))
      .filter((name) => name.endsWith('.ts'))
      .sort()
      .map((name) => name.slice(0, -3) + '.js')
  );
  assert.equal(optional.length, total);
  const uri = vscode.Uri.joinPath(
    vscode.workspace.workspaceFolders[0].uri,
    'apps/playground/search/src/filters.ts'
  );
  const source = await readFile(uri.fsPath, 'utf8');
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc, {preview: false});
  assert.ok(!doc.isDirty);
  assert.equal(
    vscode.workspace.getConfiguration('files', doc).get('autoSave'),
    'off'
  );
  const logs = [],
    trials = [];
  try {
    await waitForMarker(doc);
    const sdk = await activeSDK(mode);
    if (mode === 'control') {
      assert.ok(
        vscode.extensions.getExtension('typescriptteam.native-preview')
          ?.isActive
      );
      for (const id of [
        'runem.lit-plugin',
        'ts7-lit-analyzer.ts7-lit-extension',
      ]) {
        assert.equal(vscode.extensions.getExtension(id), undefined);
      }
    }
    if (mode === 'ts7') {
      const arm = vscode.extensions.getExtension(
        'ts7-lit-analyzer.ts7-lit-extension'
      );
      const {logger} = arm.exports.testing;
      if (logger.debugEnabled) {
        const debug = logger.debug.bind(logger);
        const short = (path) =>
          vscode.workspace
            .asRelativePath(vscode.Uri.file(path), false)
            .replaceAll('\\', '/');
        logger.debug = (event, fields) => {
          if (event === 'work.analysis') {
            const {
              id,
              project,
              events,
              checked,
              outcome,
              waitingMs,
              executionMs,
              decisions,
              counts,
            } = fields;
            logs.push({
              event,
              id,
              project,
              events,
              checked: checked.map(short),
              outcome,
              waitingMs,
              executionMs,
              decisions,
              counts,
            });
          } else if (
            event === 'work.document' &&
            fields.file === doc.fileName
          ) {
            const {id, version, action} = fields;
            logs.push({event, id, version, action});
          } else if (event === 'work.scheduled') {
            const {project, eventId, run} = fields;
            logs.push({event, project, eventId, run});
          }
          debug(event, fields);
        };
      }
    }
    // Give native language services time to start their worker processes.
    await delay(5000);
    const idle = cpu();
    await delay(2000);
    const idleCPU = elapsedCPU(idle, cpu());
    for (const interval of [500, 1000])
      for (const kind of Object.keys(series)) {
        const trial = await measure(doc, interval, kind, logs);
        if (process.env.PERF_WORK === '1') checkWork(trial);
        trials.push(trial);
        assert.equal(doc.getText(), source);
      }
    await writeFile(
      process.env.PERF_RESULT,
      JSON.stringify({
        mode,
        editor: vscode.version,
        sdk: sdk(),
        idleCPU,
        trials,
      })
    );
  } finally {
    if (doc.isDirty)
      await vscode.commands.executeCommand('workbench.action.files.revert');
    assert.equal(await readFile(uri.fsPath, 'utf8'), source);
  }
}
