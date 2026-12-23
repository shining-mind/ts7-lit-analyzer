import {
  verifyRaces,
  interruptRequest,
} from '../../.test-dist/test/provider-races.js';
import assert from 'node:assert/strict';
import {readFile, realpath, writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import * as vscode from 'vscode';

const execute = vscode.commands.executeCommand;
const root = () => vscode.workspace.workspaceFolders[0].uri;
const uri = (name) => vscode.Uri.joinPath(root(), name);
export const findings = (document) =>
  vscode.languages
    .getDiagnostics(document.uri)
    .filter((d) => d.source === 'ts7-lit-analyzer');
let host;
export async function until(label, read) {
  const deadline = Date.now() + 14000;
  do {
    const value = await read();
    if (value) return value;
    await delay(80);
  } while (Date.now() < deadline);
  console.log('Host state', JSON.stringify(host?.orchestration.snapshot()));
  throw new Error('Timed out waiting for ' + label);
}
export async function open(name, viewColumn = vscode.ViewColumn.One) {
  const document = await vscode.workspace.openTextDocument(uri(name));
  await vscode.window.showTextDocument(document, {preview: false, viewColumn});
  return document;
}
async function hover(document, type) {
  const position = document.positionAt(
    document.getText().indexOf('.count') + 2
  );
  return until('hover ' + type, async () => {
    const hovers = await execute(
      'vscode.executeHoverProvider',
      document.uri,
      position
    );
    return hovers.find((item) =>
      item.contents.some((value) => value.value?.includes('count: ' + type))
    );
  });
}
export async function change(document, before, after) {
  const index = document.getText().indexOf(before);
  assert.ok(index >= 0);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    document.uri,
    new vscode.Range(
      document.positionAt(index),
      document.positionAt(index + before.length)
    ),
    after
  );
  assert.ok(await vscode.workspace.applyEdit(edit));
}

export async function run() {
  assert.equal(vscode.version, '1.140.0');
  const native = vscode.extensions.getExtension(
    'TypeScriptTeam.native-preview'
  );
  assert.equal(native?.packageJSON.version, '1.0.2');
  const api = await native.activate();
  const events = [];
  const subscription = api.onLanguageServerInitialized((sdk) =>
    events.push(sdk)
  );
  try {
    const watchdog = new AbortController();
    try {
      await Promise.race([
        verifyProviders(events),
        delay(60000, undefined, {signal: watchdog.signal}).then(() => {
          throw new Error(
            'Provider test timed out: ' +
              JSON.stringify(host?.orchestration.snapshot())
          );
        }),
      ]);
    } finally {
      watchdog.abort();
    }
  } finally {
    subscription.dispose();
  }
}

async function verifySdk(events, after) {
  const sdk = await until(
    'active SDK',
    () => events.length > after && events.at(-1)
  );
  assert.equal(sdk.version, '7.1.0-beta');
  assert.equal(sdk.isCurrent(), true);
  assert.equal(
    await realpath(sdk.packageJsonPath),
    await realpath(new URL(import.meta.resolve('typescript/package.json')))
  );
  console.log('Verified selected SDK', sdk.version);
}

async function verifySeparateRegistration(consumer) {
  const text = consumer.getText();
  const hoverPosition = consumer.positionAt(text.indexOf('.readOnly') + 2);
  const cursor = consumer.positionAt(text.lastIndexOf('.readO') + 6);
  async function features() {
    const hovers = await execute(
      'vscode.executeHoverProvider',
      consumer.uri,
      hoverPosition
    );
    const list = await execute(
      'vscode.executeCompletionItemProvider',
      consumer.uri,
      cursor
    );
    return {
      info: hovers.find((item) =>
        item.contents.some((value) =>
          value.value?.includes('readOnly: boolean')
        )
      ),
      completion: list.items.find(
        (item) =>
          item.kind === vscode.CompletionItemKind.Property &&
          item.label === 'readOnly'
      ),
    };
  }

  async function assertPresent() {
    await until('separately registered binding', () =>
      findings(consumer).some(
        (item) =>
          item.code === 'no-incompatible-type-binding' &&
          consumer.getText(item.range) === 'readOnly'
      )
    );
    const {info, completion} = await features();
    assert.ok(info && completion);
    assert.equal(consumer.getText(info.range), 'readOnly');
    const range = completion.range.replacing ?? completion.range;
    assert.equal(consumer.getText(range), 'readO');
    assert.ok(range.end.isEqual(cursor));
  }

  assert.ok(
    !vscode.workspace.textDocuments.some(
      (doc) => doc.uri.fsPath === uri('registration.ts').fsPath
    )
  );
  await assertPresent();
  const registration = await open('registration.ts', vscode.ViewColumn.Two);
  await host.orchestration.idle();
  await change(
    registration,
    "customElements.define('x-separate', Separate);",
    '// registration removed'
  );
  assert.ok(registration.isDirty);
  await until('current project after registration removal', () => {
    const {documents, runtimes} = host.orchestration.snapshot();
    const tracked = documents.find(
      (doc) => doc.uri === registration.uri.toString(true)
    );
    const runtime = runtimes.find((item) => item.key === tracked?.projectKey);
    return (
      tracked?.version === registration.version &&
      runtime &&
      !runtime.stale &&
      !runtime.pending &&
      runtime.acceptedRevision === runtime.revision &&
      !findings(consumer).length
    );
  });
  assert.deepEqual(await features(), {info: undefined, completion: undefined});

  await change(
    registration,
    '// registration removed',
    "customElements.define('x-separate', Separate);"
  );
  await assertPresent();
  assert.equal(consumer.getText(), text);
  await execute('workbench.action.revertAndCloseActiveEditor');
  await execute('workbench.action.closeAllEditors');
  console.log(
    'Import-independent property features passed across registration changes'
  );
}

async function verifyDiscovery() {
  await host.orchestration.idle();
  const connection = host.testing.connection();
  const acquire = connection.openProject.bind(connection);
  const scopes = [];
  let resident;
  connection.openProject = async (...args) => {
    const project = await acquire(...args);
    if (args[1].includes(uri('a.ts').fsPath)) {
      assert.equal(
        resident,
        undefined,
        'Opening B must keep the original registry'
      );
      resident = project;
      const analyze = project.templates.analyzeFiles.bind(project.templates);
      project.templates.analyzeFiles = async (...parameters) => {
        scopes.push(...parameters[0]);
        return analyze(...parameters);
      };
    }
    return project;
  };
  async function check(document, message) {
    await until('current binding ' + message, () =>
      findings(document).some((item) => item.message.includes(message))
    );
    await hover(document, 'number');
    await host.orchestration.idle();
    return resident.current();
  }
  try {
    const a = await open('a.ts');
    const initial = await check(a, 'bad');
    const b = await open('b.ts');
    const version = b.version;
    const extended = await check(b, 'two');
    for (const tag of ['x-button', 'x-input']) {
      const component = initial.byTagName(tag);
      assert.ok(component.members.some((item) => item.memberName === 'count'));
      assert.equal(extended.byTagName(tag), component);
    }
    assert.ok(
      extended
        .byTagName('x-table')
        .members.some((item) => item.memberName === 'count')
    );
    function retained(view) {
      assert.equal(view.project.id, initial.project.id);
      assert.ok(view.generation > extended.generation);
      for (const tag of ['x-button', 'x-table', 'x-input'])
        assert.equal(view.byTagName(tag), extended.byTagName(tag));
    }
    await change(a, "'bad'", "'new'");
    retained(await check(a, 'new'));
    scopes.length = 0;
    await execute('workbench.action.closeActiveEditor');
    await until(
      'B closed',
      () =>
        !host.orchestration
          .snapshot()
          .documents.some((doc) => doc.uri === b.uri.toString(true)) &&
        !findings(b).length
    );
    retained(await check(a, 'new'));
    assert.ok(scopes.includes(a.fileName) && !scopes.includes(b.fileName));
    await assert.rejects(resident.templates.analyzeFile(b.fileName), /scope/);
    const reopened = await open('b.ts');
    assert.equal(reopened.version, version);
    retained(await check(reopened, 'two'));
    await change(reopened, "'two'", "'again'");
    retained(await check(reopened, 'again'));
    await execute('workbench.action.revertAndCloseActiveEditor');
    await execute('workbench.action.revertAndCloseActiveEditor');
    await host.orchestration.idle();
    await until('last consumer retired', () => !resident.current());
    console.log(
      'Resident record identity, current Problems, hover and repeated document versions passed'
    );
  } finally {
    connection.openProject = acquire;
  }
}

async function verifyCoverage() {
  let document = await open('recovery.ts');
  await until('two initial diagnostics', () => findings(document).length === 2);
  await host.orchestration.idle();
  const {logger} = host.testing;
  const entries = [];
  const original = {normal: logger.normal, verbose: logger.verbose};
  for (const [level, log] of Object.entries(original)) {
    logger[level] = function (event, fields) {
      entries.push({event, fields});
      log.call(this, event, fields);
    };
  }

  const logged = (name) =>
    entries.filter(({event}) => event === name).map(({fields}) => fields);
  const imports = () =>
    logged('discovery.incomplete').filter(
      ({code}) => code === 'unresolved-module'
    );
  const gaps = () =>
    logged('analysis.incomplete').filter(
      ({code}) => code === 'static-value-uncertainty'
    );
  const configuration = vscode.workspace.getConfiguration('ts7LitAnalyzer');
  async function level(value) {
    await configuration.update(
      'logging.level',
      value,
      vscode.ConfigurationTarget.Workspace
    );
    await until(
      'log level ' + value,
      () =>
        logger.instrumented === (value !== 'normal') &&
        logger.debugEnabled === (value === 'debug')
    );
    await host.orchestration.idle();
  }
  async function edit(before, after, count) {
    await change(document, before, after);
    await until('accepted coverage after ' + before, () => {
      const {documents, runtimes} = host.orchestration.snapshot();
      const tracked = documents.find(
        (doc) => doc.uri === document.uri.toString(true)
      );
      const runtime = runtimes.find(
        (entry) => entry.key === tracked?.projectKey
      );
      return (
        tracked?.version === document.version &&
        runtime &&
        !runtime.stale &&
        runtime.acceptedRevision === runtime.revision &&
        findings(document).length === count
      );
    });
  }

  const counts = (events) =>
    events.map(({count, recovered}) => (recovered ? 'recovered' : count));
  const checkCoverage = (discovery, analysis) => {
    assert.deepEqual(counts(imports()), discovery);
    assert.deepEqual(counts(gaps()), analysis);
    entries.length = 0;
  };

  async function checkCloseAndReopen(gapCount) {
    assert.ok(await document.save());
    const a = await open('unimported.ts');
    await until('independent A', () => findings(a).length === 1);
    await host.orchestration.idle();
    const [runtime] = host.testing.coordinator().runtimes.values();
    const key = document.uri.toString(true);
    for (const reachesB of [false, true]) {
      if (reachesB) {
        await change(
          a,
          'import {html}',
          "import './recovery.js';\nimport {html}"
        );
        await host.orchestration.idle();
      }

      await vscode.window.showTextDocument(document, {preview: false});
      await host.orchestration.idle();
      checkCoverage([], []);
      const revision = runtime.acceptedRevision;
      await execute('workbench.action.closeActiveEditor');
      await until(
        'accepted scope after closing B',
        () =>
          !runtime.openFiles.has(key) &&
          runtime.acceptedRevision > revision &&
          runtime.acceptedRevision === runtime.revision &&
          !runtime.stale &&
          !findings(document).length
      );
      assert.equal(
        runtime.view.observedImporters.includes(document.fileName),
        reachesB
      );
      assert.equal(findings(a).length, 1);
      checkCoverage([], []);

      document = await open('recovery.ts');
      await until('B accepted again', () => findings(document).length === 1);
      await host.orchestration.idle();
      checkCoverage(reachesB ? [] : [1], [gapCount]);
    }

    await vscode.window.showTextDocument(a, {preview: false});
    await execute('workbench.action.revertAndCloseActiveEditor');
    await host.orchestration.idle();
    checkCoverage([], []);
  }

  async function checkEviction(gapCount) {
    const limit = 'analysis.maxResidentProjects';
    const target = vscode.ConfigurationTarget.Workspace;
    const [runtime] = host.testing.coordinator().runtimes.values();
    try {
      await configuration.update(limit, 1, target);
      await host.orchestration.idle();
      const other = await open('intervals/consumer.ts');
      await until(
        'coverage project evicted',
        () =>
          !runtime.serverProject &&
          !findings(document).length &&
          findings(other).length
      );
      await host.orchestration.idle();
      checkCoverage([], []);
      await execute('workbench.action.closeActiveEditor');
      await vscode.window.showTextDocument(document, {preview: false});
      await until(
        'coverage after reactivation',
        () => findings(document).length === 1
      );
      await host.orchestration.idle();
      checkCoverage([1], [gapCount]);
    } finally {
      await configuration.update(limit, undefined, target);
      await host.orchestration.idle();
    }
  }

  try {
    await edit('const tag', "import './first.js';\r\nlet tag", 1);
    assert.deepEqual(
      imports().map(({count}) => count),
      [1]
    );
    assert.ok(gaps().length);
    assert.doesNotMatch(JSON.stringify(imports()), /first\.js/);
    const gapCount = gaps()[0].count;
    checkCoverage([1], [gapCount]);
    await checkCloseAndReopen(gapCount);
    await checkEviction(gapCount);
    await edit("'other'", 'false', 0);
    await edit('false', "'other'", 1);
    assert.deepEqual(imports(), []);
    assert.deepEqual(gaps(), []);

    await edit('./first.js', './other.js', 1);
    assert.deepEqual(
      imports().map(({count}) => count),
      [1]
    );
    entries.length = 0;
    const [runtime] = host.testing.coordinator().runtimes.values();
    const resident = runtime.serverProject;
    assert.ok(resident);
    const normal = resident.current();
    assert.equal(normal.moduleResolutionFallbackCount, undefined);

    await level('verbose');
    assert.equal(runtime.serverProject, resident);
    assert.equal(resident.current().project.id, normal.project.id);
    assert.deepEqual(imports(), []);
    const details = logged('discovery.incomplete.details').flatMap(
      ({issues}) => issues
    );
    assert.ok(
      details.some(
        ({file, moduleSpecifier}) =>
          file === document.fileName && moduleSpecifier === './other.js'
      )
    );
    assert.ok(
      logged('analysis.incomplete.details').some(({issues}) =>
        issues.some(({file, range}) => file === document.fileName && range)
      )
    );
    const accepted = logged('analysis.accepted');
    assert.ok(accepted.length && logged('analysis.resources').length);
    const count = accepted.at(-1).moduleResolutionFallbackCount;
    assert.equal(typeof count, 'number');
    assert.equal(count, resident.current().moduleResolutionFallbackCount);
    assert.doesNotMatch(JSON.stringify(accepted), /other\.js/);
    await level('debug');
    await level('normal');
    assert.equal(runtime.serverProject, resident);
    assert.equal(resident.current().project.id, normal.project.id);
    assert.equal(resident.current().moduleResolutionFallbackCount, undefined);
    assert.deepEqual(imports(), []);

    const connection = host.testing.connection();
    await execute('typescript.native-preview.restart');
    await until(
      'coverage on replacement server',
      () => host.testing.connection() !== connection && imports().length
    );
    await host.orchestration.idle();
    checkCoverage([1], [gapCount]);
    // Keep template ranges stable while repairing only the import.
    await edit("'./other.js'", "'./base.js' ", 1);
    checkCoverage(['recovered'], []);
    await edit("import './base.js' ;\r\nlet tag", 'const tag', 2);
    checkCoverage([], ['recovered']);
    assert.ok(await document.save());
    await host.orchestration.idle();
    checkCoverage([], []);
  } finally {
    Object.assign(logger, original);
    await configuration.update(
      'logging.level',
      undefined,
      vscode.ConfigurationTarget.Workspace
    );
    await execute('workbench.action.revertAndCloseActiveEditor');
  }
  console.log(
    'Coverage close, reopen, eviction, live logging, restart and repairs passed'
  );
}

async function verifyTemplateRecovery() {
  const document = await open('recovery.ts');
  const position = () =>
    document.positionAt(document.getText().indexOf('.readOnly') + 2);
  const readHover = async () => {
    const hovers = await execute(
      'vscode.executeHoverProvider',
      document.uri,
      position()
    );
    return hovers.find((item) =>
      item.contents.some((value) => value.value?.includes('readOnly: boolean'))
    );
  };
  async function checkCurrent(known) {
    const source = document.getText();
    const expected = [
      source.indexOf('.readOnly=', source.indexOf('.readOnly=') + 1) + 1,
    ];
    if (known) expected.unshift(source.indexOf('.readOnly') + 1);
    await until('current binding ranges after template edit', () => {
      const actual = findings(document)
        .map((d) => document.offsetAt(d.range.start))
        .sort((a, b) => a - b);
      return (
        actual.length === expected.length &&
        expected.every((start, i) => actual[i] === start)
      );
    });
    const hover = await readHover();
    if (known) {
      assert.ok(hover);
      assert.equal(document.getText(hover.range), 'readOnly');
      assert.equal(document.offsetAt(hover.range.start), expected[0]);
    } else assert.equal(hover, undefined);
  }

  await checkCurrent(true);
  await change(document, "${'bad'}", '${}');
  await checkCurrent(false);
  await change(document, '${}', "${'bad'}");
  await checkCurrent(true);
  await change(document, 'const tag', 'let tag');
  await checkCurrent(false);
  await change(document, 'let tag', 'const tag');
  await change(document, 'view`<', 'view`😀<');
  await checkCurrent(true);
  const before = document.getText();
  const cursor = document.positionAt(before.lastIndexOf('.readO') + 6);
  const list = await execute(
    'vscode.executeCompletionItemProvider',
    document.uri,
    cursor
  );
  const item = list.items.find(
    (candidate) =>
      candidate.label === 'readOnly' &&
      candidate.kind === vscode.CompletionItemKind.Property
  );
  assert.ok(item);
  const range = item.range.replacing ?? item.range;
  assert.equal(document.getText(range), 'readO');
  assert.ok(range.end.isEqual(cursor));
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, range, item.insertText ?? item.label);
  assert.ok(await vscode.workspace.applyEdit(edit));
  assert.equal(document.getText(), before.replace('.readO`', '.readOnly`'));
  await host.orchestration.idle();

  // Hold a real analysis until the editor has already repaired the input.
  const connection = host.testing.connection();
  const refreshProject = connection.refreshProject.bind(connection);
  let restore;
  let entered = false;
  let release;
  const pause = new Promise((resolve) => {
    release = resolve;
  });
  connection.refreshProject = async (...args) => {
    await refreshProject(...args);
    if (!args[1].includes(document.fileName) || restore) return;
    const [project] = args;
    const analyze = project.templates.analyzeFiles.bind(project.templates);
    project.templates.analyzeFiles = async (...parameters) => {
      const analysis = await analyze(...parameters);
      if (
        !entered &&
        analysis
          .find((result) => result.fileName === document.fileName)
          ?.issues.some((issue) => issue.code === 'static-value-uncertainty')
      ) {
        entered = true;
        await pause;
      }
      return analysis;
    };
    restore = () => {
      project.templates.analyzeFiles = analyze;
    };
  };

  try {
    await change(document, 'const tag', 'let tag');
    await until('uncertain analysis in flight', () => entered);
    await change(document, 'let tag', 'const tag');
  } finally {
    connection.refreshProject = refreshProject;
    restore?.();
    release();
  }
  await host.orchestration.idle();
  await checkCurrent(true);
  await execute('workbench.action.revertAndCloseActiveEditor');
  console.log('Template recovery and protected completion passed');
}

async function verifyPromotion(document) {
  const {logger, hover: provider} = host.testing;
  const coordinator = host.testing.coordinator();
  await host.orchestration.idle();
  const gate = Promise.withResolvers();
  const held = coordinator.scheduler.serialize(() => gate.promise);
  const position = document.positionAt(
    document.getText().indexOf('.count') + 2
  );
  const token = new vscode.CancellationTokenSource();
  const debug = logger.debug;
  const feature = coordinator.feature;
  let reads = 0;
  let starts = 0;
  coordinator.feature = function (...args) {
    if (args[0].fsPath === document.fileName) {
      reads++;
    }

    return feature.apply(this, args);
  };

  logger.debug = function (event, fields) {
    if (event === 'analysis.started') {
      starts++;
    }

    debug.call(this, event, fields);
  };

  try {
    await change(document, '${1}', "${'invalid'}");
    const [runtime] = coordinator.runtimes.values();
    const request = runtime.pending;
    assert.ok(request);
    const cancelled = provider.provideHover(document, position, token.token);
    assert.equal(request.due, true);
    token.cancel();
    assert.equal(await cancelled, undefined);
    assert.equal(runtime.pending, request);

    const live = Promise.all([
      execute('vscode.executeHoverProvider', document.uri, position),
      execute(
        'vscode.executeCompletionItemProvider',
        document.uri,
        document.positionAt(document.getText().lastIndexOf('.co') + 3)
      ),
      execute('vscode.executeDefinitionProvider', document.uri, position),
    ]);

    await until(
      'three live requests queued behind one promotion',
      () => reads >= 4
    );

    assert.equal(starts, 0);
    gate.resolve();
    const [hovers, list, links] = await live;
    assert.ok(
      hovers.some((item) =>
        item.contents.some((value) => value.value?.includes('count: number'))
      )
    );
    assert.ok(list.items.some((item) => item.label === 'count'));
    assert.ok(
      links.some((item) => item.targetUri?.fsPath === uri('base.ts').fsPath)
    );

    await until('shared diagnostic after cancellation', () =>
      findings(document).some(
        (item) =>
          item.code === 'no-incompatible-type-binding' &&
          item.message.includes('"invalid"')
      )
    );

    await coordinator.scheduler.settled();
    assert.equal(starts, 1);
    console.log(
      'Hover, completion and definition shared one promoted analysis'
    );
  } finally {
    gate.resolve();
    await held;
    logger.debug = debug;
    coordinator.feature = feature;
    token.dispose();
    await execute('workbench.action.revertAndCloseActiveEditor');
  }
}

async function verifyIntervals(first) {
  const second = await open('intervals/consumer.ts', vscode.ViewColumn.Two);
  const documents = [first, second];
  await until('two resident projects with diagnostics', () =>
    documents.every((doc) => findings(doc).length === 1)
  );
  await host.orchestration.idle();
  const {logger, coordinator} = host.testing;
  const connection = host.testing.connection();
  const original = connection.openProject.bind(connection);
  const refresh = connection.refreshProject.bind(connection);
  const debug = logger.debug;
  const configuration = vscode.workspace.getConfiguration('ts7LitAnalyzer');
  const update = (key, value) =>
    configuration.update(
      'analysis.' + key,
      value,
      vscode.ConfigurationTarget.Workspace
    );
  const accepted = host.orchestration.snapshot();
  assert.equal(
    accepted.runtimes.filter((runtime) => runtime.resident).length,
    2
  );
  let starts = 0;
  let acquisitions = 0;
  logger.debug = function (event, fields) {
    if (event === 'analysis.started') {
      starts++;
    }

    debug.call(this, event, fields);
  };

  connection.openProject = (...args) => {
    acquisitions++;
    return original(...args);
  };
  connection.refreshProject = (...args) => {
    acquisitions++;
    return refresh(...args);
  };

  try {
    for (const [key, value] of [
      ['debounceMs', 260],
      ['maxWaitMs', 620],
    ]) {
      await update(key, value);
      await until(
        'configured ' + key,
        () => coordinator().settings[key] === value
      );
      assert.deepEqual(host.orchestration.snapshot(), accepted);
      for (const document of documents) {
        const [finding] = findings(document);
        assert.equal(finding?.code, 'no-incompatible-type-binding');
        assert.equal(document.getText(finding.range), 'count');
        await hover(document, 'number');
      }
    }

    await coordinator().scheduler.settled();
    assert.equal(starts, 0);
    assert.equal(acquisitions, 0);
    console.log(
      'Live intervals retained Problems and hover in two projects without analysis'
    );
  } finally {
    connection.openProject = original;
    connection.refreshProject = refresh;
    logger.debug = debug;
    await update('debounceMs', undefined);
    await update('maxWaitMs', undefined);
    await execute('workbench.action.closeActiveEditor');
  }
}

async function verifyScheduling(document) {
  const {logger, coordinator} = host.testing;
  const connection = host.testing.connection();
  const scheduler = coordinator().scheduler;
  const configuration = vscode.workspace.getConfiguration('ts7LitAnalyzer');
  const update = (key, value) =>
    configuration.update(
      'analysis.' + key,
      value,
      vscode.ConfigurationTarget.Workspace
    );
  const original = connection.refreshProject.bind(connection);
  const debug = logger.debug;
  let previous = 'bad';

  async function replace(text) {
    await change(document, "'" + previous + "'", "'" + text + "'");
    previous = text;
  }

  try {
    await update('debounceMs', 400);
    await until(
      'configured debounce',
      () => coordinator().settings.debounceMs === 400
    );

    await host.orchestration.idle();
    const [runtime] = coordinator().runtimes.values();
    const resident = runtime.serverProject;
    assert.ok(resident);

    for (const late of [false, true]) {
      const events = [];
      const gate = Promise.withResolvers();
      let held = false;
      logger.debug = function (event, fields) {
        if (event === 'analysis.started' || event === 'analysis.finished') {
          events.push(event);
        }

        debug.call(this, event, fields);
      };

      connection.refreshProject = async (...args) => {
        assert.equal(args[0], resident);
        await original(...args);
        if (!held) {
          held = true;
          await gate.promise;
        }
      };

      try {
        await replace('held');
        await until('earlier analysis in flight', () => held);
        assert.ok(!runtime.pending?.due);
        const start = performance.now();
        await replace('first');
        await delay(Math.max(0, start + 190 - performance.now()));
        await replace('second');
        await delay(Math.max(0, start + 380 - performance.now()));
        await replace('third');
        assert.ok(!runtime.pending?.due);
        await until('timer queues successor', () => runtime.pending?.due);

        events.push('due');

        if (late) {
          await replace('fourth');
          events.push('late edit');
        }

        const barrier = scheduler.serialize(async () => events.push('barrier'));
        gate.resolve();
        await barrier;
        console.log('Scheduling trace', events.join(' -> '));
        assert.deepEqual(events, [
          'analysis.started',
          'due',
          ...(late ? ['late edit'] : []),
          'analysis.finished',
          'analysis.started',
          'analysis.finished',
          'barrier',
        ]);

        await until('latest scheduled diagnostic', () => {
          const [finding] = findings(document);
          return (
            findings(document).length === 1 &&
            finding.message ===
              `Type '"${previous}"' is not assignable to 'number'.` &&
            finding.code === 'no-incompatible-type-binding' &&
            document.getText(finding.range) === 'count'
          );
        });

        const revision = runtime.revision;
        if (late && process.env.LIT_PARITY_ROOT) {
          // The parent is observed for package lookups. A new source beside
          // this project's local include patterns cannot change its program.
          const parent = vscode.Uri.file(process.env.LIT_PARITY_ROOT);
          assert.equal(
            vscode.Uri.joinPath(parent, 'project').fsPath,
            root().fsPath
          );
          await writeFile(
            vscode.Uri.joinPath(parent, 'sibling.ts').fsPath,
            'export const other = 1;',
            {flag: 'wx'}
          );
        }
        await delay(550);
        await scheduler.settled();
        assert.equal(runtime.revision, revision);
        assert.equal(runtime.pending, undefined);
        assert.equal(events.at(-1), 'barrier');
      } finally {
        gate.resolve();
      }
    }
  } finally {
    connection.refreshProject = original;
    logger.debug = debug;
    await update('debounceMs', undefined);
    await execute('workbench.action.revertAndCloseActiveEditor');
  }
}

async function verifyStandaloneStyles() {
  const connection = host.testing.connection();
  const original = connection.openStylesheetProject;
  const claims = [];
  connection.openStylesheetProject = async function (...args) {
    const project = await original.apply(this, args);
    const dispose = project.dispose.bind(project);
    const claim = {project, closed: false};
    project.dispose = async () => {
      await dispose();
      claim.closed = true;
    };
    claims.push(claim);
    return project;
  };
  const names = async (doc, prefix) => {
    const offset = doc.getText().indexOf(prefix) + prefix.length;
    return (
      await execute(
        'vscode.executeCompletionItemProvider',
        doc.uri,
        doc.positionAt(offset)
      )
    ).items.map(completionLabel);
  };
  const close = () => execute('workbench.action.revertAndCloseActiveEditor');
  try {
    const variables = await open('alpha/variables.css');
    assert.ok((await names(variables, 'var(--')).includes('--local-accent'));
    assert.equal(claims.length, 0);
    await close();
    const first = await open('alpha/card.css');
    const invalid = (doc) =>
      findings(doc).find((item) => item.code === 'no-undocumented-css-part');
    await until('first stylesheet project', () => invalid(first));
    assert.equal(invalid(first).severity, vscode.DiagnosticSeverity.Error);
    const view = claims[0].project.current();
    assert.deepEqual(
      view.byTagName('x-local-card').declaration.cssParts.map(({name}) => name),
      ['alpha']
    );
    assert.deepEqual(view.byTagName('x-unused-card').declaration.cssParts, []);
    const path = uri('alpha/card.ts').fsPath;
    const saved = await readFile(path, 'utf8');
    await writeFile(path, saved.replace('@csspart alpha', '@csspart gamma'));
    await until('closed source changed on disk', async () =>
      (await names(first, '::part(')).includes('gamma')
    );
    await writeFile(path, saved);
    await until('closed source restored on disk', async () =>
      (await names(first, '::part(')).includes('alpha')
    );
    const live = () => claims.filter((claim) => !claim.closed);
    const shared = live()[0];
    const second = await open('alpha/card.scss');
    await until('same project SCSS', () => invalid(second));
    assert.equal(live().length, 1);
    assert.equal(live()[0], shared);
    assert.ok((await names(second, '::part(')).includes('alpha'));
    await close();
    const other = await open('beta/card.css');
    await until('independent stylesheet project', () => invalid(other));
    assert.equal(invalid(other).severity, vscode.DiagnosticSeverity.Warning);
    const suggestions = await names(other, '::part(');
    assert.ok(suggestions.includes('beta') && !suggestions.includes('alpha'));
    assert.equal(live().length, 2);
    assert.ok(!shared.closed);
    const independent = live()[1];
    await close();
    await until('second project released', () => independent.closed);
    await vscode.window.showTextDocument(first);
    await change(first, 'missing', 'alpha');
    await until(
      'accepted documented part',
      async () =>
        !invalid(first) && (await names(first, '::part(')).includes('alpha')
    );
    const component = await open('alpha/card.ts');
    await change(component, '@csspart alpha', '@csspart updated');
    await until('standalone metadata update', () => invalid(first));
    assert.equal(first.getText(invalid(first).range), 'alpha');
    const trigger = (mode) =>
      vscode.workspace
        .getConfiguration('ts7LitAnalyzer')
        .update('analysis.trigger', mode, vscode.ConfigurationTarget.Workspace);
    try {
      await trigger('onSave');
      await until(
        'save-only stylesheet owner',
        () => host.testing.coordinator().settings.trigger === 'onSave'
      );
      await host.orchestration.idle();
      await change(component, '@csspart updated', '@csspart deferred');
      const count = claims.length;
      assert.ok(!(await names(first, '::part(')).includes('deferred'));
      assert.equal(claims.length, count);
      assert.equal(invalid(first), undefined);
      assert.ok(await component.save());
      await until('saved stylesheet metadata', async () =>
        (await names(first, '::part(')).includes('deferred')
      );
    } finally {
      await trigger(undefined);
      await until(
        'restore onType',
        () => host.testing.coordinator().settings.trigger === 'onType'
      );
    }
    await close();
    await vscode.window.showTextDocument(first);
    await close();
    await until('last stylesheet released', () =>
      claims.every((item) => item.closed)
    );
  } finally {
    connection.openStylesheetProject = original;
  }
}

async function verifyStyles() {
  const doc = await open('styles.ts');
  const text = doc.getText();
  const at = (word, delta = 1) => {
    assert.ok(text.includes(word));
    return doc.positionAt(text.indexOf(word) + delta);
  };
  await until('embedded CSS findings', () =>
    findings(doc).some((item) => doc.getText(item.range) === 'typo-css')
  );
  const diagnostics = findings(doc).filter(
    (item) => item.code === 'no-invalid-css'
  );
  assert.ok(
    diagnostics.every(
      (item) =>
        item.severity === vscode.DiagnosticSeverity.Warning &&
        item.range.start.line !== 4
    )
  );
  const typo = diagnostics.find(
    (item) => doc.getText(item.range) === 'typo-css'
  );
  await writeFile(
    uri('style-finding.json').fsPath,
    JSON.stringify({
      start: [typo.range.start.line, typo.range.start.character],
      end: [typo.range.end.line, typo.range.end.character],
      message: typo.message,
    })
  );
  const complete = async (position, name) =>
    (
      await execute('vscode.executeCompletionItemProvider', doc.uri, position)
    ).items.find((item) => completionLabel(item) === name);
  assert.equal(
    doc.getText((await complete(at('backg', 5), 'background')).range),
    'backg'
  );
  assert.equal(
    doc.getText((await complete(at('part(he`', 7), 'heading')).range),
    'he'
  );
  const hover = await execute(
    'vscode.executeHoverProvider',
    doc.uri,
    at('--accent', 3)
  );
  assert.ok(
    hover.some((item) =>
      item.contents.some((part) => part.value.includes('Accent color'))
    )
  );
  for (const word of ['x-style-card', '--accent']) {
    const links = await execute(
      'vscode.executeDefinitionProvider',
      doc.uri,
      at(word, 3)
    );
    assert.ok(
      links.some(
        (item) =>
          (item.targetUri ?? item.uri).fsPath === uri('style-card.ts').fsPath
      )
    );
  }
  const colors = await execute('vscode.executeDocumentColorProvider', doc.uri);
  assert.ok(colors.some((item) => doc.getText(item.range) === '#abcdef'));
  const literal = colors.find((item) => doc.getText(item.range) === '#123456');
  assert.ok(literal);
  const presentations = (range) =>
    execute(
      'vscode.executeColorPresentationProvider',
      new vscode.Color(0, 1, 0, 1),
      {uri: doc.uri, range}
    );
  const options = await presentations(literal.range);
  const edit = options.find(
    (item) => item.textEdit?.newText.toLowerCase() === '#00ff00'
  )?.textEdit;
  assert.ok(edit?.range.isEqual(literal.range));
  const changes = new vscode.WorkspaceEdit();
  changes.set(doc.uri, [edit]);
  assert.ok(await vscode.workspace.applyEdit(changes));
  assert.equal(doc.getText(), text.replace('#123456', edit.newText));
  await change(doc, edit.newText, '${12}');
  // The aggregate VS Code command can fall back to its generic color picker.
  const token = new vscode.CancellationTokenSource();
  try {
    const stale = await host.testing.colors.provideColorPresentations(
      literal.color,
      {document: doc, range: literal.range},
      token.token
    );
    assert.ok(!stale?.length);
  } finally {
    token.dispose();
  }
  const component = await open('style-card.ts');
  await change(component, '@csspart heading', '@csspart title');
  await until('updated part documentation', () =>
    findings(doc).some((item) => doc.getText(item.range) === 'heading')
  );
  await execute('workbench.action.revertAndCloseActiveEditor');
  await vscode.window.showTextDocument(doc);
  await execute('workbench.action.revertAndCloseActiveEditor');
}

async function verifyProviders(events) {
  const extension = vscode.extensions.getExtension(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  const consumer = await open('unimported.ts');
  host = await extension.activate();
  await verifySeparateRegistration(consumer);
  await verifyDiscovery();
  await verifyCoverage();
  await verifyTemplateRecovery();
  await verifyScheduling(await open('src/incompatible-type-binding.ts'));
  const legacy = await open('src/incompatible-type-binding.ts');
  await until('legacy diagnostics', () => findings(legacy).length === 1);
  await verifySdk(events, 0);
  const reports = [];
  async function checkSaved(document, file, line, column) {
    await until(file + ' diagnostic', () => findings(document).length === 1);
    const [diagnostic] = findings(document);
    const {start, end} = diagnostic.range;
    assert.equal(document.uri.fsPath, uri(file).fsPath);
    assert.equal(document.isDirty, false);
    assert.equal(diagnostic.code, 'no-incompatible-type-binding');
    assert.equal(diagnostic.severity, vscode.DiagnosticSeverity.Error);
    assert.equal(
      diagnostic.message,
      `Type '"bad"' is not assignable to 'number'.`
    );
    assert.equal(document.getText(diagnostic.range), 'count');
    assert.deepEqual(
      [start.line, start.character, end.line, end.character],
      [line, column, line, column + 5]
    );
    reports.push({
      uri: document.uri.toString(),
      start: [start.line, start.character],
      end: [end.line, end.character],
      severity: vscode.DiagnosticSeverity[diagnostic.severity].toLowerCase(),
      code: diagnostic.code,
      message: diagnostic.message,
    });
  }

  await checkSaved(legacy, 'src/incompatible-type-binding.ts', 5, 3);
  await verifyIntervals(legacy);
  for (const tag of ['decorated-counter', 'mapped-counter']) {
    const file = 'src/' + tag + '-consumer.ts';
    const doc = await open(file);
    await checkSaved(doc, file, 5, 3);
    await hover(doc, 'number');
  }

  const native = await open('native.ts');
  async function checkLibraries() {
    await host.orchestration.idle();
    const owner = host.testing.coordinator();
    const project = owner.runtimes.get(
      owner.associations.get(native.uri.toString(true))
    ).serverProject;
    const [result] = await project.templates.analyzeFiles([native.fileName]);
    const source = native.getText();
    const offset = source.indexOf('${values}');
    assert.ok(offset > 0);
    assert.deepEqual(
      result.issues.filter(
        ({range}) => !range || (range.start < offset + 9 && range.end > offset)
      ),
      []
    );
    const [error] = findings(native).filter(
      (d) => native.getText(d.range) === 'textContent'
    );
    assert.equal(
      native.offsetAt(error.range.start),
      source.lastIndexOf('textContent')
    );
    assert.equal(error.code, 'no-incompatible-type-binding');
    await until('textContent read type', async () => {
      const hovers = await execute(
        'vscode.executeHoverProvider',
        native.uri,
        native.positionAt(source.indexOf('.textContent') + 2)
      );
      return hovers.some((h) =>
        h.contents.some((c) => /textContent: string(?:\r?\n|`|$)/.test(c.value))
      );
    });
  }
  const nativeNames = () =>
    findings(native)
      .map((item) => native.getText(item.range))
      .sort()
      .join();
  await until(
    'native writes in the server project',
    () => nativeNames() === 'extra,popover,textContent,value,variant'
  );
  await checkLibraries();
  await change(native, 'extra:number', 'extra:string');
  await until(
    'unsaved native augmentation',
    () => nativeNames() === 'popover,textContent,value,variant'
  );
  await checkLibraries();
  const beforeLibraryRestart = events.length;
  const priorConnection = host.testing.connection();
  await execute('typescript.native-preview.restart');
  await until(
    'library inputs on replacement server',
    () =>
      host.testing.connection() &&
      host.testing.connection() !== priorConnection &&
      nativeNames() === 'popover,textContent,value,variant'
  );
  await verifySdk(events, beforeLibraryRestart);
  await checkLibraries();
  await execute('workbench.action.revertAndCloseActiveEditor');
  await verifyStandaloneStyles();
  await verifyStyles();
  const vector = await open('alpha/vector.ts');
  await until('strict SVG diagnostics', () => findings(vector).length === 2);
  const svgFindings = findings(vector).sort((a, b) =>
    a.range.start.compareTo(b.range.start)
  );
  assert.deepEqual(
    svgFindings.map((item) => [item.code, vector.getText(item.range)]),
    [
      ['no-unknown-tag-name', 'circel'],
      ['no-incompatible-type-binding', 'id'],
    ]
  );
  await saveFindings('vector.json', svgFindings);
  await execute('workbench.action.closeActiveEditor');

  const levels = await open('levels.ts');
  await until(
    'warning and unsuppressed native error',
    () => findings(levels).length === 2
  );
  const items = findings(levels).sort((a, b) =>
    a.range.start.compareTo(b.range.start)
  );
  assert.deepEqual(
    items.map((item) => [item.code, item.severity, levels.getText(item.range)]),
    [
      [
        'no-incompatible-type-binding',
        vscode.DiagnosticSeverity.Error,
        'value',
      ],
      ['no-unclosed-tag', vscode.DiagnosticSeverity.Warning, 'section'],
    ]
  );
  assert.equal(
    levels.offsetAt(items[0].range.start),
    levels.getText().lastIndexOf('value')
  );
  await saveFindings('levels.json', items);
  await change(levels, '<section>', '<section></section>');
  await until(
    'only the error remains',
    () =>
      findings(levels).length === 1 &&
      findings(levels)[0].severity === vscode.DiagnosticSeverity.Error
  );
  await change(levels, '<section></section>', '<section>');
  await until('both severities restored', () => findings(levels).length === 2);
  await change(levels, '${1}', '${"ok"}');
  await until(
    'only the warning remains',
    () =>
      findings(levels).length === 1 &&
      findings(levels)[0].severity === vscode.DiagnosticSeverity.Warning
  );
  await change(levels, '<section>', '<section></section>');
  await until('warning cleared', () => !findings(levels).length);
  await execute('workbench.action.revertAndCloseActiveEditor');
  const mixed = await open('mixed.ts');
  await until('mixed diagnostics', () => findings(mixed).length === 3);
  assert.deepEqual(
    findings(mixed)
      .map((item) => mixed.getText(item.range))
      .sort(),
    ['bad', 'count', 'disabled']
  );
  assert.ok(
    findings(mixed).some((item) => item.code === 'no-noncallable-event-binding')
  );
  assert.equal(findings(legacy).length, 1);
  const info = await hover(mixed, 'number');
  assert.equal(mixed.getText(info.range), 'count');
  assert.ok(
    info.contents.some((value) =>
      value.value?.replaceAll('&nbsp;', ' ').includes('Value from base')
    )
  );
  const target = uri('base.ts');
  assert.ok(
    !vscode.window.visibleTextEditors.some(
      (editor) => editor.document.uri.fsPath === target.fsPath
    )
  );
  const links = await execute(
    'vscode.executeDefinitionProvider',
    mixed.uri,
    info.range.start
  );
  const link = links.find((item) => item.targetUri?.fsPath === target.fsPath);
  assert.ok(link, JSON.stringify(links));
  assert.equal(link.targetRange.start.line, 2);
  console.log(
    'Mixed diagnostics, documentation and inherited definition passed'
  );
  const partial = await open('partial.ts');
  const cursor = partial.positionAt(partial.getText().lastIndexOf('.co') + 3);
  const list = await until('completion', async () => {
    const result = await execute(
      'vscode.executeCompletionItemProvider',
      partial.uri,
      cursor
    );
    return result.items.some((item) => item.label === 'count') && result.items;
  });
  const item = list.find((entry) => entry.label === 'count');
  assert.equal(partial.getText(item.range.replacing ?? item.range), 'co');
  assert.ok(!list.some((entry) => entry.label === 'active'));
  console.log('Completion passed');
  await verifyPromotion(partial);
  const unknown = await open('unknown.ts');
  await host.orchestration.idle();
  for (const [doc, pos] of [
    [unknown, unknown.positionAt(unknown.getText().indexOf('.count') + 2)],
    [legacy, new vscode.Position(0, 0)],
  ]) {
    const hovers = await execute('vscode.executeHoverProvider', doc.uri, pos);
    assert.ok(
      !hovers.some((h) =>
        h.contents.some((v) => v.value?.includes('count: number'))
      )
    );
    const links = await execute(
      'vscode.executeDefinitionProvider',
      doc.uri,
      pos
    );
    assert.ok(!links.some((link) => link.targetUri?.fsPath === target.fsPath));
  }
  const plain = await open('plain.txt');
  assert.equal(findings(plain).length, 0);
  assert.ok(
    !host.orchestration
      .snapshot()
      .documents.some((doc) => doc.uri === plain.uri.toString(true))
  );
  const app = await open('app.ts');
  const component = await open('lib/element.ts', vscode.ViewColumn.Two);
  const errorOn = (line) =>
    findings(app).length === 1 && findings(app)[0].range.start.line === line;
  await checkSaved(app, 'app.ts', 2, 17);
  await writeFile(uri('diagnostics.json').fsPath, JSON.stringify(reports));
  async function verifyReferencedDefinition() {
    const links = await execute(
      'vscode.executeDefinitionProvider',
      app.uri,
      findings(app)[0].range.start
    );
    const target = links.find(
      (link) => link.targetUri?.fsPath === component.uri.fsPath
    );
    assert.ok(target, JSON.stringify(links));
    assert.match(
      component.getText(target.targetRange),
      /^(?:declare )?count(?:: number;?)?$/
    );
  }
  await verifyReferencedDefinition();
  await hover(app, 'number');
  await change(component, 'count: number', 'count: string');
  await component.save();
  await hover(app, 'string');
  assert.ok(errorOn(3));
  await change(component, 'count: string', 'count: number');
  await component.save();
  await hover(app, 'number');
  assert.ok(errorOn(2));
  const changeType = (from, to) =>
    change(component, 'count: ' + from, 'count: ' + to);
  await verifyRaces(
    host,
    app,
    component,
    changeType,
    (type) => hover(app, type),
    () => !findings(app).length
  );
  assert.ok(errorOn(3));
  const projectKey = () =>
    host.orchestration
      .snapshot()
      .documents.find((doc) => doc.uri === app.uri.toString(true))?.projectKey;
  const previous = projectKey();
  assert.ok(previous);
  const componentKey = host.orchestration
    .snapshot()
    .documents.find(
      (doc) => doc.uri === component.uri.toString(true)
    )?.projectKey;
  assert.ok(componentKey && componentKey !== previous);
  const trigger = async () => {
    await changeType('string', 'boolean');
    await changeType('boolean', 'string');
  };
  const initializations = events.length;
  await interruptRequest(host, app, trigger, false);
  await until(
    'replacement pipe',
    () => projectKey() && projectKey() !== previous
  );
  await hover(app, 'string');
  assert.equal(events.length, initializations);
  assert.ok(errorOn(3));
  console.log(
    'Pending hover rejected and recovered on the same SDK without a restart'
  );
  const beforeRestart = projectKey();
  await interruptRequest(host, app, trigger, true);
  await verifySdk(events, initializations);
  await until(
    'new server association',
    () => projectKey() && projectKey() !== beforeRestart
  );
  await hover(app, 'string');
  assert.ok(errorOn(3));
  await execute('workbench.action.revertAndCloseActiveEditor');
  await until('restored consumer', () => errorOn(2));
  await verifyReferencedDefinition();
  await hover(app, 'number');
  const reopened = await open('lib/element.ts', vscode.ViewColumn.Two);
  const configuration = vscode.workspace.getConfiguration('ts7LitAnalyzer');
  await configuration.update(
    'analysis.trigger',
    'onSave',
    vscode.ConfigurationTarget.Workspace
  );
  await until('initial onSave results', () => errorOn(2));
  await change(reopened, 'count: number', 'count: string');
  await until('stale findings cleared', () => !findings(app).length);
  await delay(300);
  const deferred = await execute(
    'vscode.executeHoverProvider',
    app.uri,
    app.positionAt(app.getText().indexOf('.count') + 2)
  );
  assert.ok(
    !deferred.some((h) => h.contents.some((v) => v.value?.includes('count: ')))
  );
  assert.ok(
    host.orchestration
      .snapshot()
      .runtimes.every((runtime) => runtime.stale && !runtime.pending)
  );
  await reopened.save();
  await hover(app, 'string');
  assert.ok(errorOn(3));
  await change(reopened, 'count: string', 'count: number');
  await reopened.save();
  await until('saved consumer', () => errorOn(2));
  await hover(app, 'number');
  await change(reopened, 'count: number', 'count: string');
  await until(
    'deferred discard clears stale errors',
    () => !findings(app).length
  );
  await execute('workbench.action.revertAndCloseActiveEditor');
  await until('discarded deferred edit', () => errorOn(2));
  await hover(app, 'number');
  console.log('Save-triggered analysis and stale result suppression passed');
  await execute('workbench.action.closeAllEditors');
  await until('close cleanup', () =>
    [app, legacy, mixed].every((doc) => !findings(doc).length)
  );
  console.log('Providers passed across edits, restart and close');
}

export function completionLabel(item) {
  return typeof item.label === 'string' ? item.label : item.label.label;
}

async function saveFindings(file, items) {
  await writeFile(
    uri(file).fsPath,
    JSON.stringify(
      items.map((item) => ({
        start: [item.range.start.line, item.range.start.character],
        end: [item.range.end.line, item.range.end.character],
        severity: vscode.DiagnosticSeverity[item.severity].toLowerCase(),
        message: item.message,
        code: item.code,
      }))
    )
  );
}
