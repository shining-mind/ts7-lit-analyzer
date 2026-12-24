import {verifyIndependentRequests} from './isolation.js';
import assert from 'node:assert/strict';
import {readFile, realpath, writeFile, unlink, rename} from 'node:fs/promises';
import {basename, dirname, join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import * as vscode from 'vscode';
import type {API} from 'typescript/async';
import type {TemplateAnalysisSessionImpl} from '../../analyzer-core/src/template/analysis.js';
import type {ProjectRuntime} from '../src/host/project-runtime.js';
import {execute, type TestHost} from '../test/helpers/host-api.js';
import {open, change, findings, until} from './providers.js';

const errorLine = (doc: vscode.TextDocument) =>
  findings(doc).find(
    (d) =>
      d.code === 'no-incompatible-type-binding' ||
      (typeof d.code === 'object' &&
        d.code.value === 'no-incompatible-type-binding')
  )?.range.start.line;
const baseline = process.env.LIT_SELECTIVE_BASELINE === '1';

async function features(doc: vscode.TextDocument, type: string | undefined) {
  const text = doc.getText();
  const pos = doc.positionAt(text.indexOf('.count') + 2);
  const hovers = await execute('vscode.executeHoverProvider', doc.uri, pos);
  const hover = hovers
    .flatMap((h) => h.contents)
    .find((x) => typeof x !== 'string' && x.value.includes('count: '));
  const list = await execute(
    'vscode.executeCompletionItemProvider',
    doc.uri,
    doc.positionAt(text.lastIndexOf('.co') + 3)
  );
  const item = list.items.find(
    (i) => i.label === 'count' && i.kind === vscode.CompletionItemKind.Property
  );
  const definitions = await execute(
    'vscode.executeDefinitionProvider',
    doc.uri,
    pos
  );
  const link = definitions.find((l) =>
    l.targetUri?.fsPath.endsWith('/lib/element.ts')
  );
  if (type) {
    assert.ok(
      hover &&
        typeof hover !== 'string' &&
        hover.value.includes('count: ' + type),
      JSON.stringify(hover)
    );
    assert.equal(item?.detail, type);
    assert.ok(link);
  } else {
    assert.ok(!hover && !item && !link, JSON.stringify({hover, item, link}));
  }
}

async function canonical(
  api: API<true>,
  consumer: vscode.TextDocument,
  path: string,
  text: string
) {
  let reads = 0;
  await until('canonical change', async () => {
    const snapshot = await api.getCurrentLanguageServerSnapshot();
    try {
      reads++;
      const project = await snapshot.getDefaultProjectForFile(
        consumer.fileName
      );
      return (await project?.program.getSourceFile(path))?.text === text;
    } finally {
      await snapshot.dispose();
    }
  });
  console.log('Canonical reads until match', reads);
}

export async function run() {
  const app = await open('app.ts');
  const extension = vscode.extensions.getExtension<TestHost>(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  assert.ok(extension);
  const host = await extension.activate();
  const independent = await open(
    'intervals/consumer.ts',
    vscode.ViewColumn.Two
  );
  const path = vscode.Uri.joinPath(
    vscode.workspace.workspaceFolders![0].uri,
    'lib/element.ts'
  ).fsPath;
  const initial = await readFile(path, 'utf8');
  const changed = initial.replace('count: number', 'count: string');
  assert.notEqual(changed, initial);
  assert.equal(Buffer.byteLength(initial), Buffer.byteLength(changed));
  const ready = async () => {
    await until('both consumers', () =>
      [app, independent].every((d) => errorLine(d) === 2)
    ).catch((error) => {
      console.log('State', JSON.stringify(host.orchestration.snapshot()));
      throw error;
    });
    await host.orchestration.idle();
  };
  await ready();
  const {coordinator, connection, logger} = host.testing;
  const owner = coordinator();
  const found = [app, independent].map((d) =>
    owner.runtimes.get(owner.associations.get(d.uri.toString(true)) ?? '')
  );
  assert.ok(found[0] && found[1]);
  const residents: [ProjectRuntime, ProjectRuntime] = [found[0], found[1]];
  assert.ok(residents[0] && residents[1]);
  const [first, second] = residents;
  assert.notEqual(first, second);
  if (!baseline || process.env.LIT_ISOLATION === '1') {
    await verifyIndependentRequests(
      host,
      app,
      independent,
      [first, second],
      baseline
    );
    if (process.env.LIT_ISOLATION === '1') return;
    await ready();
  }
  const work = residents.map(() => ({
    starts: 0,
    checks: 0,
    accepted: 0,
    attempts: 0,
    clears: 0,
  }));
  function reset() {
    for (const w of work)
      for (const k of Object.keys(w) as (keyof typeof w)[]) w[k] = 0;
  }
  const restore: (() => void)[] = [];
  const server = connection();
  assert.ok(server);
  const debug = logger.debug;
  logger.debug = function (event, fields) {
    const i = residents.findIndex(
      (r) => r.association.key === fields?.projectKey
    );
    if (i >= 0 && event === 'analysis.started') work[i].starts++;
    return debug.call(this, event, fields);
  };
  restore.push(() => {
    logger.debug = debug;
  });
  const refresh = server.refreshProject;
  server.refreshProject = function (project, ...args) {
    const i = residents.findIndex((r) => r.serverProject === project);
    if (i >= 0) work[i].attempts++;
    return refresh.call(this, project, ...args);
  };
  restore.push(() => {
    server.refreshProject = refresh;
  });
  residents.forEach((r, i) => {
    assert.ok(r.serverProject);
    const templates = r.serverProject.templates as TemplateAnalysisSessionImpl;
    const check = templates['checkFile'];
    templates['checkFile'] = function (...args) {
      work[i].checks++;
      return check.apply(this, args);
    };
    restore.push(() => {
      templates['checkFile'] = check;
    });
  });
  const output = owner.host.output;
  const clear = output.clear;
  output.clear = function (uris) {
    for (const uri of uris)
      residents.forEach((r, i) => {
        if (r.openFiles.has(uri)) work[i].clears++;
      });
    return clear.call(this, uris);
  };
  restore.push(() => {
    output.clear = clear;
  });
  const publish = output.publish.bind(output);
  output.publish = (results, versions, ...other) => {
    const outcome = publish(results, versions, ...other);
    const accepted = outcome.status === 'accepted';
    if (accepted)
      [app, independent].forEach((d, i) => {
        if (results.some((r) => r.fileName === d.fileName)) work[i].accepted++;
      });
    return outcome;
  };
  const empty = {starts: 0, checks: 0, accepted: 0, attempts: 0, clears: 0};
  try {
    if (!baseline) {
      // No tab has ever been opened for the component. Do not query any
      // language provider or take a probe snapshot before Problems changes.
      assert.ok(
        !vscode.workspace.textDocuments.some((doc) => doc.fileName === path)
      );
      for (const [text, line] of [
        [changed, 3],
        [initial, 2],
      ] as const) {
        reset();
        await writeFile(path, text, {flag: 'r+'});
        await until(
          'never opened dependency',
          () => errorLine(app) === line || residents[0].error
        );
        assert.equal(residents[0].error, undefined);
        assert.ok(
          !host.orchestration
            .snapshot()
            .documents.some((doc) => doc.uri.endsWith('/lib/element.ts'))
        );
        assert.deepEqual(work[1], empty);
        assert.equal(work[0].accepted, 1);
      }
    }
    for (const trigger of ['onType', 'onSave']) {
      await vscode.workspace
        .getConfiguration('ts7LitAnalyzer')
        .update(
          'analysis.trigger',
          trigger,
          vscode.ConfigurationTarget.Workspace
        );
      await delay(250);
      await ready();
      const lib = await open('lib/element.ts', vscode.ViewColumn.Three);
      await ready();
      await features(independent, 'number');
      await features(app, 'number');
      reset();
      const background = await vscode.workspace.openTextDocument(
        vscode.Uri.joinPath(
          vscode.workspace.workspaceFolders![0].uri,
          'loose.ts'
        )
      );
      await delay(240);
      assert.ok(
        !host.orchestration
          .snapshot()
          .documents.some((d) => d.uri === background.uri.toString(true))
      );
      assert.deepEqual(work, [empty, empty]);
      for (const type of ['string', 'number']) {
        reset();
        const line = type === 'string' ? 3 : 2;
        await change(
          lib,
          'count: ' + (type === 'number' ? 'string' : 'number'),
          'count: ' + type
        );
        if (trigger === 'onSave') {
          await until('deferred consumer', () => !findings(app).length);
          await delay(300);
          assert.equal(work[0].starts, 0);
          if (!baseline) {
            await features(app, undefined);
            await features(independent, 'number');
          }
          console.log('Deferred', JSON.stringify(work));
          assert.ok(await lib.save());
        }
        await until(
          'referenced consumer ' + type,
          () => errorLine(app) === line
        );
        await host.orchestration.idle();
        console.log('Selective', trigger, type, JSON.stringify(work));
        if (!baseline) {
          assert.deepEqual(work[1], empty);
          assert.equal(work[0].accepted, 1);
          assert.equal(work[0].checks, 1);
          await features(independent, 'number');
          await features(app, type);
        }
      }
      if (!baseline && trigger === 'onSave') {
        reset();
        await change(lib, 'count: number', 'count: string');
        await until('deferred before discard', () => !findings(app).length);
        await features(app, undefined);
        assert.equal(work[0].starts, 0);
      }
      await execute('workbench.action.revertAndCloseActiveEditor');
      await until(
        'component closed',
        () =>
          !host.orchestration
            .snapshot()
            .documents.some((doc) => doc.uri === lib.uri.toString(true))
      );
      await ready();
      if (!baseline) {
        await features(app, 'number');
        assert.deepEqual(work[1], empty);
      }
      for (const probe of [true, false]) {
        for (const [text, line] of [
          [changed, 3],
          [initial, 2],
        ] as const) {
          reset();
          await writeFile(path, text, {flag: 'r+'});
          if (probe)
            await canonical(
              (server as typeof server & {client: API<true>}).client,
              app,
              path,
              text
            );
          if (baseline) await delay(1200);
          else
            await until(
              'automatic external refresh',
              () => errorLine(app) === line
            );
          await host.orchestration.idle();
          console.log(
            'External',
            trigger,
            probe,
            line,
            errorLine(app),
            JSON.stringify(work)
          );
          if (!baseline) {
            assert.deepEqual(work[1], empty);
            assert.equal(work[0].accepted, 1);
            await features(app, line === 3 ? 'string' : 'number');
          }
        }
      }
      if (baseline)
        await canonical(
          (server as typeof server & {client: API<true>}).client,
          app,
          path,
          initial
        );
    }
    if (!baseline) await verifyNonImports(host, residents[0]);
  } finally {
    output.publish = publish;
    for (const undo of restore.reverse()) undo();
  }
  if (!baseline) await verifyRedirect(host);
}

async function verifyNonImports(host: TestHost, runtime: ProjectRuntime) {
  const doc = await open('unimported.ts');
  const root = vscode.workspace.workspaceFolders![0].uri;
  const path = (name: string) => vscode.Uri.joinPath(root, name).fsPath;
  const registration = path('registration.ts');
  const initial = await readFile(registration, 'utf8');
  const config = path('tsconfig.json');
  const originalConfig = await readFile(config, 'utf8');
  const hasError = () => errorLine(doc) !== undefined;
  await until('unimported diagnostic', hasError);
  await host.orchestration.idle();
  assert.ok(runtime.serverProject?.inputs());
  assert.ok(
    runtime.serverProject!.inputs()!.sources.includes(path('global.d.ts'))
  );
  async function verify(
    label: string,
    action: () => PromiseLike<void>,
    type?: string
  ) {
    const before = runtime.revision;
    await action();
    await until(
      label,
      () =>
        runtime.revision > before &&
        !runtime.controller &&
        !runtime.pending &&
        (runtime.error ||
          (runtime.acceptedRevision > before &&
            !runtime.stale &&
            hasError() === (type === 'boolean')))
    );
    assert.equal(runtime.error, undefined, label);
    await host.orchestration.idle();
    const hovers = await execute(
      'vscode.executeHoverProvider',
      doc.uri,
      doc.positionAt(doc.getText().indexOf('.readOnly') + 2)
    );
    const value = hovers
      .flatMap((h) => h.contents)
      .find((x) => typeof x !== 'string' && x.value.includes('readOnly: '));
    if (type)
      assert.ok(
        value &&
          typeof value !== 'string' &&
          value.value.includes('readOnly: ' + type),
        label + JSON.stringify(value)
      );
    else assert.ok(!value, label);
    console.log('Verified', label);
  }

  // A subsequent replacement can leave the program dirty even after
  // VS Code has refreshed the background model.
  for (let turn = 0; turn < 2; turn++) {
    await verify(
      'ambient change',
      () =>
        vscode.workspace.fs.writeFile(
          vscode.Uri.file(path('global.d.ts')),
          Buffer.from('type SharedFlag = string;')
        ),
      'string'
    );
    await verify(
      'atomic replacement',
      async () => {
        await writeFile(path('pending.tmp'), 'type SharedFlag = boolean;');
        await rename(path('pending.tmp'), path('global.d.ts'));
      },
      'boolean'
    );
  }
  await verify('registration deletion', () => unlink(registration));
  await verify(
    'registration recreation',
    () => writeFile(registration, initial),
    'boolean'
  );
  const configWithout = JSON.parse(originalConfig);
  configWithout.exclude.push('registration.ts');
  await verify('configuration exclusion', () =>
    writeFile(config, JSON.stringify(configWithout))
  );

  const added = path('new-registration.ts');
  const version = doc.version;
  await verify(
    'registration already listed by another project',
    () => createSharedRegistration(host, runtime, added, initial),
    'boolean'
  );
  assert.equal(doc.version, version);
  assert.ok(runtime.serverProject?.inputs()?.sources.includes(added));
  await verify('new registration deletion', () => unlink(added));

  await verify(
    'configuration restoration',
    () => writeFile(config, originalConfig),
    'boolean'
  );
}

async function createSharedRegistration(
  host: TestHost,
  consumer: ProjectRuntime,
  file: string,
  text: string
) {
  // Hold real notifications until a second project has committed the new file.
  const owner = host.testing.coordinator();
  const external = owner.external;
  // The workspace and the directory watcher may use different spellings
  // of the same path (for example /var and /private/var on macOS).
  const physical = join(await realpath(dirname(file)), basename(file));
  const notifications: {path: string; structural: boolean}[] = [];
  owner.external = (path: string, structural: boolean) => {
    if (path === file || path === physical)
      notifications.push({path, structural});
    else external.call(owner, path, structural);
  };

  try {
    await host.orchestration.idle();
    await writeFile(file, text);
    await until('registration creation event', () =>
      notifications.some((event) => event.structural)
    );
    const observer = await open('observer/index.ts', vscode.ViewColumn.Three);
    const other = await until('observer project', () => {
      const key = owner.associations.get(observer.uri.toString(true)) ?? '';
      const resident = owner.runtimes.get(key);
      return resident?.acceptedRun && resident;
    });
    await host.orchestration.idle();
    assert.notEqual(other, consumer);
    const otherInputs = other.serverProject?.inputs();
    const consumerInputs = consumer.serverProject?.inputs();
    assert.ok(otherInputs && consumerInputs);
    assert.ok(otherInputs.sources.includes(file));
    assert.ok(!consumerInputs.roots.includes(file));
    assert.ok(!consumerInputs.sources.includes(file));
  } finally {
    owner.external = external;
  }

  for (const {path, structural} of notifications)
    owner.external(path, structural);
  assert.ok(consumer.stale);
}

async function verifyRedirect(host: TestHost) {
  const doc = await open('redirect/app.ts');
  const owner = host.testing.coordinator();
  const runtime = await until('redirect project', () => {
    const active = owner.runtimes.get(
      owner.associations.get(doc.uri.toString(true)) ?? ''
    );
    return active?.acceptedRun && active;
  });
  const manifest = vscode.Uri.joinPath(
    doc.uri,
    '../node_modules/@test/router/package.json'
  ).fsPath;
  const inputs = runtime.serverProject?.inputs();
  assert.ok(inputs?.resolutionFiles);
  assert.ok(
    inputs.resolutionFiles.includes(manifest),
    JSON.stringify(inputs.resolutionFiles)
  );
  const membership = [...inputs.sources].sort();
  for (const name of ['left', 'right'])
    assert.ok(
      membership.some((path) => path.endsWith('/dist/' + name + '.d.ts'))
    );
  async function check(expected: string) {
    const list = await execute(
      'vscode.executeCompletionItemProvider',
      doc.uri,
      doc.positionAt(doc.getText().indexOf('.>') + 1)
    );
    assert.deepEqual(
      list.items
        .filter(
          (item) =>
            typeof item.label === 'string' &&
            ['left', 'right'].includes(item.label)
        )
        .map((item) => item.label),
      [expected]
    );
  }
  await check('left');
  const initial = await readFile(manifest, 'utf8');
  for (const side of ['right', 'left']) {
    const revision = runtime.acceptedRevision;
    await writeFile(manifest, initial.replace('left.js', side + '.js'));
    await until('package export to ' + side, async () => {
      await host.orchestration.idle();
      return runtime.acceptedRevision > revision;
    }).catch((error) => {
      console.log(
        'Redirect',
        runtime.revision,
        runtime.acceptedRevision,
        runtime.error,
        [...runtime.resolutionChanges]
      );
      throw error;
    });
    const currentInputs = runtime.serverProject?.inputs();
    assert.ok(currentInputs);
    assert.deepEqual([...currentInputs.sources].sort(), membership);
    await check(side);
  }
}
