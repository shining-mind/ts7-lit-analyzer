import {traceProviders} from '../performance/editor/performance.js';
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import * as vscode from 'vscode';
import {
  findings,
  open,
  until,
} from '../../packages/vscode-extension/e2e/providers.js';

import type {TestHost} from '../../packages/vscode-extension/test/helpers/host-api.js';

type MapWork = Record<
  'maps' | 'sources' | 'bytes' | 'decodes' | 'syntax' | 'releases' | 'projects',
  number
>;

export async function run() {
  const source = process.env.MAP_SOURCE === '1';
  const report = process.env.MAP_REPORT;
  const samples: Record<string, number[]> = {
    launchToDriver: [
      performance.timeOrigin +
        performance.now() -
        Number(process.env.MAP_LAUNCH),
    ],
    openToAnalysis: [],
    firstF12: [],
    warmF12: [],
  };
  const started = performance.now();
  const documents = [await open('view.ts'), await open('view1.ts')];
  const host = await vscode.extensions
    .getExtension<TestHost>('ts7-lit-analyzer.ts7-lit-extension')!
    .activate();
  await until('mapped consumer diagnostics', () =>
    documents.every(
      (doc) =>
        findings(doc).filter((d) => doc.getText(d.range) === 'variant')
          .length === 4
    )
  );
  await host.orchestration.idle();
  samples.openToAnalysis.push(performance.now() - started);
  const coordinator = host.testing.coordinator();
  const runtime = coordinator.runtimes.get(
    coordinator.associations.get(documents[0].uri.toString(true))!
  );
  assert.ok(runtime?.serverProject);
  const project = runtime.serverProject;
  const view = project.current();
  const inputs = project.inputs()?.sources;
  assert.ok(inputs);
  const root = resolve(dirname(documents[0].fileName), '..');
  const destinations = ['library', 'node_modules/metadata-peer'];
  const names = ['variant', 'label'];
  const files = destinations.map((directory, i) =>
    join(
      root,
      directory,
      source ? 'src' : 'dist',
      (i ? 'peer' : 'base') + (source ? '.ts' : '.d.ts')
    )
  );
  const expected = await Promise.all(
    files.map((file) => readFile(file, 'utf8'))
  );
  assert.equal(
    inputs.filter((file) =>
      /\/(library|metadata-peer|metadata-kit)\//.test(file)
    ).length,
    5
  );
  assert.ok(
    inputs.every(
      (file) => !file.endsWith('/src/base.ts') && !file.endsWith('/src/peer.ts')
    )
  );
  assert.equal(
    host.orchestration.snapshot().runtimes.filter((r) => r.resident).length,
    1
  );
  const connection = host.testing.connection();
  assert.ok(connection);
  const {mapWork: work} = connection as typeof connection & {mapWork?: MapWork};
  const cold = {...work};
  if (work && !report) {
    assert.equal(cold.maps, 0);
    assert.equal(cold.sources, 0);
  }

  const trace =
    report && process.env.TS_API_TIMING_DIR
      ? traceProviders(host.testing.logger)
      : undefined;
  async function request(
    doc: vscode.TextDocument,
    index: number,
    times: number[]
  ) {
    const name = names[index];
    const offset = doc.getText().indexOf('.' + name) + 1;
    assert.ok(offset > 0);
    const position = doc.positionAt(offset);
    const finish = trace?.begin(
      times === samples.firstF12 ? 'firstF12' : 'warmF12',
      'definition',
      doc,
      offset
    );
    const start = performance.now();
    const links = await vscode.commands.executeCommand<vscode.DefinitionLink[]>(
      'vscode.executeDefinitionProvider',
      doc.uri,
      position
    );
    times.push(performance.now() - start);
    assert.equal(links.length, 1);
    const [link] = links;
    assert.ok(link.originSelectionRange && link.targetSelectionRange);
    assert.equal(link.targetUri.fsPath, files[index]);
    assert.equal(doc.getText(link.originSelectionRange), name);
    const lines = expected[index].split('\n');
    const {start: selection, end} = link.targetSelectionRange;
    assert.equal(selection.line, end.line);
    assert.equal(
      lines[selection.line].slice(selection.character, end.character),
      name
    );
    assert.ok(link.targetRange.contains(link.targetSelectionRange));
    assert.equal(link.targetRange.start.line, selection.line);
    assert.equal(link.targetRange.end.line, selection.line);
    assert.equal(
      lines[selection.line].slice(
        link.targetRange.start.character,
        link.targetRange.end.character
      ),
      lines[selection.line].trim()
    );
    finish?.();
  }

  for (const index of [0, 1]) {
    await request(documents[0], index, samples.firstF12);
  }

  const first = {...work};
  for (let i = 0; i < (report ? 10 : 1); i++) {
    for (const doc of documents) {
      for (const index of [0, 1]) {
        await request(doc, index, samples.warmF12);
      }
    }
  }

  assert.equal(project.current(), view);
  assert.deepEqual(project.inputs()?.sources, inputs);
  assert.equal(
    host.orchestration.snapshot().runtimes.filter((r) => r.resident).length,
    1
  );
  if (work && !report) {
    assert.equal(first.maps, source ? 2 : 0);
    assert.equal(first.sources, source ? 2 : 0);
    assert.equal(first.decodes, source ? 2 : 0);
    assert.equal(first.syntax, first.releases);
    assert.equal(first.projects, cold.projects);
    assert.deepEqual({...work}, first);
  }

  if (report) {
    if (trace) {
      assert.ok(work, 'Missing declaration map observations');
      for (const value of Object.values(work))
        assert.ok(Number.isSafeInteger(value) && value >= 0);
      assert.equal(work.syntax, work.releases, 'Unreleased syntax resources');
    }
    await writeFile(
      report,
      JSON.stringify({
        samples,
        projects: 1,
        pid: process.pid,
        cold,
        first,
        warm: work,
        providers: trace?.points,
      })
    );
  } else {
    const definition = await project.templates.definition(
      documents[0].fileName,
      documents[0].getText().indexOf('.variant') + 1
    );
    const file = join(root, 'library/src/base.ts');
    const text = await readFile(file, 'utf8');
    assert.ok(definition?.target.identifierRange);
    const [span] = await project.verifyLocations(file, text, [
      {
        ...definition.target,
        identifierRange: definition.target.identifierRange,
        originalOffset: text.indexOf('variant:'),
      },
    ]);
    assert.ok(span);
    assert.equal(
      text.slice(span.identifierRange.start, span.identifierRange.end),
      'variant'
    );
    assert.equal(project.current(), view);
    assert.deepEqual(project.inputs()?.sources, inputs);
    if (source) {
      const {verifyNavigation} = await import('./verify-navigation.js');
      await verifyNavigation(host, runtime, documents[0], root);
    }
  }
}
