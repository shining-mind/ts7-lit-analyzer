import assert from 'node:assert/strict';
import {realpath, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import * as vscode from 'vscode';
import {
  AnalysisCapability,
  capabilityStatus,
} from '../../../packages/analyzer-core/dist/index.js';
import {
  connectToServer,
  ServerSynchronizationError,
  type ServerConnection,
  type ServerProject,
} from '../../../packages/analyzer-core/dist/server/connection.js';
import {
  analyze,
  consumers,
  traceRules,
  verify,
  verifyTrace,
} from '../batch-fixture.js';
import type {ExtensionAPI, TypeScriptSDK} from 'typescript/vscode';
import type {RulePolicy} from '../../../packages/analyzer-core/dist/template/rule-engine/policy.js';

async function eventually<T>(
  read: () => T | undefined | Promise<T | undefined>
): Promise<T> {
  const end = Date.now() + 20000;
  do {
    const value = await read();
    if (value) return value;
    await delay(80);
  } while (Date.now() < end);
  throw new Error(
    'Timed out waiting for a synchronized Native Preview project'
  );
}

async function synchronize(
  connection: ServerConnection,
  documents: vscode.TextDocument[],
  inputs: ReturnType<typeof consumers>,
  sdk: TypeScriptSDK,
  resident?: ServerProject
) {
  const files = documents.map(({fileName}) => fileName);
  const expected = new Map(
    documents.map((document, i) => {
      assert.equal(document.getText(), inputs[i].text);
      return [document.fileName, inputs[i].text];
    })
  );
  const versions = documents.map(({version}) => version);
  const options = {
    expected,
    isCurrent: () =>
      sdk.isCurrent() &&
      documents.every((doc, i) => !doc.isClosed && doc.version === versions[i]),
  };
  const previous = resident?.current();
  const project = await eventually(async () => {
    try {
      if (resident) {
        await connection.refreshProject(resident, files, undefined, options);
        return resident;
      }
      const association = await connection.defaultProject(files[0]);
      if (association?.configFileName) {
        return await connection.openProject(
          association,
          files,
          undefined,
          options
        );
      }
    } catch (error) {
      if (!(error instanceof ServerSynchronizationError)) throw error;
      assert.equal(resident?.current(), previous);
    }
    return undefined;
  });

  assert.ok(options.isCurrent());
  for (const [file, text] of expected) {
    assert.equal(await project.sourceText(file), text);
  }

  const view = project.current();
  assert.ok(view);
  if (previous) {
    assert.equal(view.project.id, previous.project.id);
    assert.notEqual(view.snapshotId, previous?.snapshotId);
    assert.ok(view.generation > previous.generation);
  }

  for (const i of inputs.keys()) {
    const tag = 'perf-card-' + i;
    const record = view.byTagName(tag);
    assert.ok(record);
    assert.equal(
      capabilityStatus(record, AnalysisCapability.semantics),
      previous ? 'complete' : 'not-collected'
    );
    if (previous) {
      assert.equal(record, previous.byTagName(tag), 'Lost a retained ' + tag);
    }
  }

  return project;
}

async function interrupt(
  project: ServerProject,
  files: string[],
  refresh?: () => Promise<void>
) {
  const previous = project.templates.current();
  const controller = new AbortController();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const visitors = (
    project.templates as unknown as {selectPolicy: () => RulePolicy}
  ).selectPolicy().active as Array<RulePolicy['active'][number]>;
  // Hold a real rule traversal open until the host cancels or refresh commits.
  visitors.push({
    id: 'test-interruption',
    defaults: 'off',
    strict: 'off',
    severity: 'error',
    create() {
      return {
        file() {
          started.resolve();
          return release.promise;
        },
      };
    },
  });
  const pending = project.templates.analyzeFiles(files, {
    signal: controller.signal,
  });
  try {
    await Promise.race([started.promise, pending]);
    assert.equal(project.templates.current(), previous);
    if (refresh) {
      await refresh();
      assert.notEqual(project.current()?.snapshotId, previous?.snapshotId);
    } else {
      controller.abort();
    }

    release.resolve();
    await assert.rejects(pending, refresh ? /superseded/ : /abort/i);
    assert.equal(project.templates.current(), previous);
  } finally {
    release.resolve();
    visitors.pop();
  }
}

async function editFirst(document: vscode.TextDocument, input: {text: string}) {
  const start = document.getText().indexOf('bad');
  assert.ok(start >= 0);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    document.uri,
    new vscode.Range(
      document.positionAt(start),
      document.positionAt(start + 3)
    ),
    'new'
  );
  assert.ok(await vscode.workspace.applyEdit(edit));
  input.text = input.text.replace('bad', 'new');
  assert.equal(document.getText(), input.text);
}

export async function run() {
  const native = vscode.extensions.getExtension<ExtensionAPI>(
    'TypeScriptTeam.native-preview'
  );
  assert.ok(native);
  assert.equal(vscode.version, '1.140.0');
  assert.equal(native.packageJSON.version, '1.0.2');
  const arm = process.env.LIT_BATCH_ARM;
  const inputs = consumers('editor').slice(
    0,
    Number(process.env.LIT_BATCH_SIZE)
  );
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  assert.ok(folder);
  const documents: vscode.TextDocument[] = [];
  let sdk: TypeScriptSDK | undefined;
  const subscription = (await native.activate()).onLanguageServerInitialized(
    (event) => {
      sdk = event;
    }
  );
  let connection: ServerConnection | undefined;
  try {
    for (const {name} of inputs) {
      const document = await vscode.workspace.openTextDocument(
        vscode.Uri.joinPath(folder, name)
      );
      await vscode.window.showTextDocument(document, {preview: false});
      documents.push(document);
    }
    const files = documents.map(({fileName}) => fileName);
    const selected = await eventually(() => sdk);
    assert.ok(process.env.LIT_PERF_SDK);
    assert.ok(selected.packageJsonPath);
    assert.equal(selected.version, '7.1.0-beta');
    assert.equal(
      await realpath(selected.packageJsonPath),
      await realpath(join(process.env.LIT_PERF_SDK, 'package.json'))
    );
    connection = await connectToServer(
      await selected.initializeAPIConnection()
    );
    const samples: Record<string, number[]> = {};
    const work: Record<
      string,
      {
        trace: ReturnType<typeof traceRules>;
        initialGeneration: number;
        finalGeneration: number;
      }
    > = {};
    const owners: {
      path: 'batch' | 'sequential';
      project: ServerProject;
      trace: ReturnType<typeof traceRules> | undefined;
    }[] = [];
    const verifying = arm === 'verify';
    assert.ok(verifying || arm === 'batch' || arm === 'sequential');
    const paths: ('batch' | 'sequential')[] = verifying
      ? ['sequential', 'batch']
      : [arm as 'batch' | 'sequential'];
    for (const path of paths) {
      const project = await synchronize(
        connection,
        documents,
        inputs,
        selected
      );
      const trace =
        verifying || process.env.TS_API_TIMING_DIR
          ? traceRules(project.templates)
          : undefined;
      owners.push({path, project, trace});
    }

    if (verifying) {
      assert.notEqual(
        owners[0].project.current()?.project.id,
        owners[1].project.current()?.project.id
      );
    }

    async function check(phase: 'initial' | 'edited') {
      let control;
      for (const {path, project, trace} of owners) {
        const initial = project.current();
        assert.ok(initial);
        if (trace) trace.length = 0;
        const start = verifying ? undefined : performance.now();
        const results = await analyze(
          project.templates,
          files,
          path,
          project.current
        );
        if (!verifying) {
          samples[phase] = [performance.now() - start!];
        }

        const final = project.current();
        assert.ok(final);
        verify(results, inputs, final, true);
        if (phase === 'edited') {
          assert.equal(
            final,
            initial,
            'A retained component should not need enrichment'
          );
        }

        if (trace) {
          verifyTrace(
            trace,
            inputs,
            final.generation,
            phase === 'initial' && path === 'sequential'
          );
          if (verifying) {
            console.log(
              'Template analysis',
              phase,
              path,
              JSON.stringify(trace)
            );
          }
          work[phase] = {
            trace: [...trace],
            initialGeneration: initial.generation,
            finalGeneration: final.generation,
          };
        }

        if (verifying) {
          const output = results.map(
            ({fileName, documents, cssDocuments, diagnostics, issues}) => ({
              fileName,
              documents,
              cssDocuments,
              diagnostics,
              issues,
            })
          );
          if (control) {
            assert.deepEqual(output, control);
          } else {
            control = output;
          }
        }
        assert.ok(selected.isCurrent());
      }
    }

    async function editAndRefresh() {
      await editFirst(documents[0], inputs[0]);
      assert.ok(connection);
      for (const {project} of owners) {
        await synchronize(connection, documents, inputs, selected, project);
      }
    }

    await check('initial');
    if (verifying) {
      await interrupt(owners[1].project, files);
      await interrupt(owners[1].project, files, editAndRefresh);
    } else {
      await editAndRefresh();
    }

    await check('edited');
    for (const {project} of owners) {
      await project.dispose();
    }
    if (verifying) {
      console.log(
        'Verified cancellation, refresh during analysis, identity and result parity on',
        selected.version
      );
      return;
    }

    assert.ok(process.env.LIT_PERF_REPORT);
    await writeFile(
      process.env.LIT_PERF_REPORT,
      JSON.stringify({
        samples,
        work,
        pid: process.pid,
        hostPeakRssBytes: process.resourceUsage().maxRSS * 1024,
      })
    );
  } finally {
    subscription.dispose();
    await connection?.dispose();
  }
}
