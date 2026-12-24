import assert from 'node:assert/strict';
import {readFile, realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import * as vscode from 'vscode';
import {API} from 'typescript/async';
import {isExpressionStatement, isBinaryExpression} from 'typescript/ast/is';
import type {ExtensionAPI, TypeScriptSDK} from 'typescript/vscode';
import type {ServerConnection} from '@ts7-lit-analyzer/analyzer-core/server';
import type {TrackedDocument} from '../src/host/documents.js';
import type {ConnectionState} from '../src/host/native-connection.js';
import type {NativeProjectAssociation} from '../src/host/native-project-router.js';
import {compareCanonicalReads} from './canonical.js';
import {ProjectAssociationRegistry} from '../src/host/project-association-registry.js';
import {NativeConnection} from '../src/host/native-connection.js';
import {NativeProjectRouter} from '../src/host/native-project-router.js';

async function eventually<T>(
  label: string,
  read: () => T | undefined | false | Promise<T | undefined | false>
): Promise<T> {
  const end = Date.now() + 15000;
  do {
    const value = await read();
    if (value) return value;
    await delay(80);
  } while (Date.now() < end);
  throw new Error(`Timed out waiting for ${label}`);
}

async function evidence(
  api: API<true>,
  consumer: vscode.TextDocument,
  component: vscode.TextDocument,
  expected: string
) {
  const result = await eventually(
    `synchronized ${expected} program`,
    async () => {
      const snapshot = await api.getCurrentLanguageServerSnapshot();
      try {
        const project = await snapshot.getDefaultProjectForFile(
          consumer.fileName
        );
        if (!project?.configFileName) return;
        assert.equal(
          await realpath(project.configFileName),
          await realpath(
            join(
              vscode.workspace.workspaceFolders![0].uri.fsPath,
              'tsconfig.json'
            )
          )
        );
        const app = await project.program.getSourceFile(consumer.fileName);
        const counter = await project.program.getSourceFile(component.fileName);
        if (
          app?.text !== consumer.getText() ||
          counter?.text !== component.getText()
        )
          return;
        const statement = app.statements.at(-1);
        assert.ok(statement && isExpressionStatement(statement));
        const assignment = statement.expression;
        assert.ok(isBinaryExpression(assignment));
        const [target, source] = await project.checker.getTypeAtLocation([
          assignment.left,
          assignment.right,
        ]);
        return {
          type: await project.checker.typeToString(target),
          assignable: await project.checker.isTypeAssignableTo(source, target),
        };
      } finally {
        await snapshot.dispose();
      }
    }
  );
  assert.deepEqual(result, {type: expected, assignable: expected === 'string'});
  console.log('Canonical check', result);
}

async function checkCore(
  owner: NativeConnection,
  consumer: vscode.TextDocument,
  expected: string
) {
  const connection = await eventually('core connection', () => owner.current());
  const name = consumer.fileName;
  const router = new NativeProjectRouter(owner);
  const association = await router.associate(tracked(consumer));
  assert.equal(association.kind, 'configured');
  const project = await connection.openProject(association.project, [name]);
  try {
    const result = await project.templates.analyzeFile(name);
    assert.equal(result.issues.length, 0, JSON.stringify(result.issues));
    assert.deepEqual(
      result.diagnostics.map((item) => item.source),
      expected === 'number' ? ['no-incompatible-type-binding'] : []
    );
    const hover = await project.templates.hoverProperty(
      name,
      consumer.getText().indexOf('.count') + 1
    );
    assert.equal(hover?.typeText, expected);
    console.log('Core check', expected, result.diagnostics.length);
  } finally {
    await project.dispose();
  }
}

function tracked(document: vscode.TextDocument): TrackedDocument {
  return {
    uri: document.uri.toString(),
    fileName: document.fileName,
    workspaceFolder: vscode.workspace
      .getWorkspaceFolder(document.uri)!
      .uri.toString(true),
    text: document.getText(),
    version: document.version,
    isDirty: document.isDirty,
  };
}

async function checkRouting(
  owner: NativeConnection,
  api: API<true>,
  open: (
    name: string,
    column: vscode.ViewColumn,
    folder?: vscode.Uri
  ) => Promise<vscode.TextDocument>,
  consumer: vscode.TextDocument
) {
  const [first, second] = vscode.workspace.workspaceFolders!;
  const connection = owner.current();
  assert.ok(connection);
  const router = new NativeProjectRouter(owner);
  const app = tracked(consumer);
  const other = tracked(
    await open('other.ts', vscode.ViewColumn.One, second.uri)
  );
  const shared = tracked(await open('shared.ts', vscode.ViewColumn.One));
  const referenced = tracked(
    await open('lib/element.ts', vscode.ViewColumn.One)
  );
  const loose = tracked(await open('loose.ts', vscode.ViewColumn.One));
  const config = (folder: vscode.WorkspaceFolder) =>
    vscode.Uri.joinPath(folder.uri, 'tsconfig.json').fsPath;

  await eventually('open project files', async () => {
    const snapshot = await api.getCurrentLanguageServerSnapshot();
    try {
      const a = await snapshot.getDefaultProjectForFile(app.fileName);
      const b = await snapshot.getDefaultProjectForFile(other.fileName);
      const lib = await snapshot.getDefaultProjectForFile(referenced.fileName);
      const inferred = await snapshot.getDefaultProjectForFile(loose.fileName);
      return (
        a &&
        b &&
        lib &&
        inferred &&
        a.parsedCommandLine.fileNames.some(
          (file) => file === shared.fileName
        ) &&
        b.parsedCommandLine.fileNames.some(
          (file) => file === shared.fileName
        ) &&
        (await b.program.getSourceFile(referenced.fileName))
      );
    } finally {
      await snapshot.dispose();
    }
  });

  const a = await router.associate(app);
  const b = await router.associate(other);
  assert.equal(a.workspaceFolder, first.uri.toString(true));
  assert.equal(b.workspaceFolder, second.uri.toString(true));
  assert.notEqual(a.key, b.key);
  assert.equal(a.configFileName, config(first));
  assert.equal(b.configFileName, config(second));
  const lib = await router.associate(referenced);
  assert.equal(
    lib.configFileName,
    vscode.Uri.joinPath(first.uri, 'lib/tsconfig.json').fsPath
  );
  const selected = await router.associate(shared);
  const snapshot = await api.getCurrentLanguageServerSnapshot();
  try {
    const expected = await snapshot.getDefaultProjectForFile(shared.fileName);
    assert.ok(expected);
    assert.ok(expected.configFileName);
    assert.ok(
      [a.configFileName, b.configFileName].includes(expected.configFileName)
    );
    assert.equal(selected.configFileName, expected.configFileName);
  } finally {
    await snapshot.dispose();
  }
  console.log('Routing check multi-root, shared file and reference passed');

  await checkEviction(router, connection, app, other, a.key, b.key);
  await checkReassociation(owner, router, connection, loose, a);
}

async function checkEviction(
  router: NativeProjectRouter,
  connection: ServerConnection,
  app: TrackedDocument,
  other: TrackedDocument,
  firstKey: string,
  secondKey: string
) {
  const evictions: unknown[] = [];
  const registry = new ProjectAssociationRegistry({
    router,
    logger: {
      normal() {},
      debug() {},
      error() {},
      verbose(event, data) {
        if (event === 'project.evicted') evictions.push(data?.projectKey);
      },
    },
    isDisposed: () => false,
    maxResidentProjects: () => 1,
    cancelPending() {},
    isDocumentOpen: () => true,
  });
  async function activate(document: TrackedDocument) {
    await registry.associate(document);
    const runtime = registry.runtimeFor(document);
    assert.ok(runtime);
    registry.activate(runtime);
    await registry.makeResident(runtime);
    assert.equal(runtime.serverProject, undefined);
    assert.ok(runtime.association.project);
    runtime.serverProject = await connection.openProject(
      runtime.association.project,
      [document.fileName]
    );
    return runtime.serverProject;
  }

  const original = await activate(app);
  await connection.refreshProject(original, [app.fileName]);
  const originalView = original.current();
  assert.ok(originalView);
  const firstRuntime = registry.runtimeFor(app);
  assert.ok(firstRuntime);
  firstRuntime.coverage = {
    discovery: new Map([
      ['unresolved-module', {signature: './first.js', owners: new Set()}],
    ]),
    analysis: new Map(),
    verboseSession: undefined,
  };
  const next = await activate(other);
  assert.equal(firstRuntime.coverage, undefined);
  assert.equal(original.current(), undefined);
  assert.ok(next.current()?.byTagName('x-reference'));
  const restored = await activate(app);
  assert.equal(next.current(), undefined);
  assert.notEqual(original, restored);
  assert.notEqual(originalView.project.id, restored.current()?.project.id);
  await assert.rejects(
    connection.refreshProject(original, [app.fileName]),
    /inactive/
  );
  assert.deepEqual(evictions, [firstKey, secondKey]);
  assert.equal(
    (await restored.templates.analyzeFile(app.fileName)).diagnostics.length,
    1
  );
  await restored.dispose();
  console.log('Routing check LRU eviction and recovery passed');
}

async function checkReassociation(
  owner: NativeConnection,
  router: NativeProjectRouter,
  connection: ServerConnection,
  loose: TrackedDocument,
  configured: NativeProjectAssociation
) {
  const inferred = await router.associate(loose);
  assert.equal(inferred.kind, 'inferred');
  assert.equal(inferred.configFileName, undefined);
  const prior = await connection.openProject(inferred.project, [
    loose.fileName,
  ]);
  const before = prior.current();
  assert.ok(configured.configFileName);
  const file = vscode.Uri.file(configured.configFileName);
  const settings = JSON.parse(await readFile(file.fsPath, 'utf8'));
  settings.files.push('loose.ts');
  await vscode.workspace.fs.writeFile(
    file,
    Buffer.from(JSON.stringify(settings))
  );
  const changed = await eventually('inferred file reassociation', async () => {
    const route = await router.associate(loose);
    return route.kind === 'configured' && route;
  });
  assert.equal(owner.current(), connection);
  assert.equal(changed.key, configured.key);
  assert.notEqual(changed.key, inferred.key);
  await assert.rejects(
    connection.openProject(inferred.project, [loose.fileName]),
    /association changed/
  );
  await assert.rejects(
    connection.refreshProject(prior, [loose.fileName]),
    /association changed/
  );
  assert.equal(prior.current(), before);
  await prior.dispose();
  const current = await connection.openProject(changed.project, [
    loose.fileName,
  ]);
  assert.equal(
    current.current()?.project.configFileName,
    configured.configFileName
  );
  await current.dispose();
  console.log(
    'Routing check inferred to configured on the same connection passed'
  );
}

export async function run() {
  const manifest = new URL(import.meta.resolve('typescript/package.json'));
  const version = '7.1.0-beta';
  assert.equal(JSON.parse(await readFile(manifest, 'utf8')).version, version);
  assert.equal(vscode.version, '1.140.0');
  const native = vscode.extensions.getExtension<ExtensionAPI>(
    'TypeScriptTeam.native-preview'
  );
  assert.equal(native?.packageJSON.version, '1.0.2');
  const root = vscode.workspace.workspaceFolders![0].uri;
  const open = async (
    name: string,
    column: vscode.ViewColumn,
    folder = root
  ) => {
    const document = await vscode.workspace.openTextDocument(
      vscode.Uri.joinPath(folder, name)
    );
    await vscode.window.showTextDocument(document, {
      viewColumn: column,
      preview: false,
    });
    return document;
  };
  const consumer = await open('app.ts', vscode.ViewColumn.One);
  const component = await open('counter.ts', vscode.ViewColumn.Two);
  const extension = await native.activate();
  let status: ConnectionState | undefined;
  const owner = new NativeConnection(
    extension,
    () => consumer.fileName,
    (state) => {
      status = state;
      console.log(
        'Core connection',
        state.status,
        state.status === 'unavailable' ? state.message : ''
      );
    }
  );
  const events: TypeScriptSDK[] = [];
  const subscription = extension.onLanguageServerInitialized((sdk) =>
    events.push(sdk)
  );
  async function connect(after: number) {
    const sdk = await eventually(
      'native-preview initialization',
      () => events.length > after && events.at(-1)
    );
    console.log('Selected SDK', sdk.version, 'initializations', events.length);
    assert.equal(sdk.version, version);
    assert.equal(sdk.isCurrent(), true);
    assert.ok(sdk.packageJsonPath);
    assert.equal(await realpath(sdk.packageJsonPath), await realpath(manifest));
    const api = await API.fromLSPConnection({
      pipe: await sdk.initializeAPIConnection(),
    });
    return api;
  }
  let api;
  try {
    if (process.env.LIT_PROBE_BUNDLED === '1') {
      const sdk = await eventually('bundled SDK', () => events.at(-1));
      assert.equal(sdk.version, '7.0.2');
      const failure = await eventually(
        'old SDK rejection',
        () => status?.status === 'unavailable' && status
      );
      assert.match(failure.message, /7\.0\.2.*7\.1\.0-beta/);
      assert.equal(owner.current(), undefined);
      return;
    }
    api = await connect(0);
    await evidence(api, consumer, component, 'number');
    await checkCore(owner, consumer, 'number');
    await compareCanonicalReads(
      api,
      await open('response.ts', vscode.ViewColumn.One),
      eventually
    );
    await checkRouting(owner, api, open, consumer);
    await vscode.window.showTextDocument(component, vscode.ViewColumn.Two);
    const original = consumer.version;
    const start = component.getText().indexOf('number');
    assert.ok(start >= 0);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(
      component.uri,
      new vscode.Range(
        component.positionAt(start),
        component.positionAt(start + 6)
      ),
      'string'
    );
    assert.ok(await vscode.workspace.applyEdit(edit));
    assert.ok(component.isDirty);
    assert.match(await readFile(component.fileName, 'utf8'), /count: number/);
    await evidence(api, consumer, component, 'string');
    await checkCore(owner, consumer, 'string');
    await api.close();
    api = undefined;
    const before = events.length;
    const previous = owner.current();
    assert.ok(previous);
    const previousAssociation = await previous.defaultProject(
      consumer.fileName
    );
    assert.ok(previousAssociation);
    const resident = await previous.openProject(previousAssociation, [
      consumer.fileName,
    ]);
    // Releasing another lease on this same pipe must leave the resident usable.
    await checkCore(owner, consumer, 'string');
    const retained = await resident.templates.analyzeFile(consumer.fileName);
    assert.deepEqual(retained.issues, []);
    assert.deepEqual(retained.diagnostics, []);
    await vscode.commands.executeCommand('typescript.native-preview.restart');
    await eventually(
      'ready replacement connection',
      () =>
        events.length > before &&
        owner.current() &&
        owner.current() !== previous &&
        events.at(-1)?.isCurrent()
    );
    api = await connect(before);
    await evidence(api, consumer, component, 'string');
    await checkCore(owner, consumer, 'string');
    assert.notEqual(owner.current(), previous);
    assert.equal(resident.current(), undefined);
    const replacement = owner.current();
    assert.ok(replacement);
    await assert.rejects(
      replacement.openProject(previousAssociation, [consumer.fileName]),
      /association changed/
    );
    await assert.rejects(previous.defaultProject(consumer.fileName), /closing/);
    assert.equal(consumer.version, original);
    assert.ok(component.isDirty);
    assert.match(await readFile(component.fileName, 'utf8'), /count: number/);
    console.log('Native-preview cross-document and restart checks passed.');
  } finally {
    subscription.dispose();
    await owner.dispose();
    await api?.close();
    await vscode.commands.executeCommand(
      'workbench.action.revertAndCloseActiveEditor'
    );
  }
}
