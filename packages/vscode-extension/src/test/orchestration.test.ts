import {suite, test} from 'vitest';
import assert from 'node:assert/strict';
import * as vscode from 'vscode';
import {restoreFile} from './restore-file.js';

import {
  DocumentTracker,
  editorFile,
  type TrackedDocument,
} from '../host/documents.js';
import {
  EditorAnalysisCoordinator,
  type CoordinatorLogger,
} from '../host/coordinator.js';
import {LitProviders} from '../host/providers.js';
import {FeatureStartup} from '../host/feature-startup.js';
import {candidate, project, unexpectedStylesheets} from './server-project.js';
import {SpawnedProjectRouter} from './spawned-project-router.js';

function fixtureUri(folder: string, ...segments: string[]): vscode.Uri {
  const workspaceFolder = vscode.workspace.workspaceFolders?.find(
    (candidate) => candidate.name === folder
  );
  assert.ok(workspaceFolder, `Missing workspace folder ${folder}`);
  return vscode.Uri.joinPath(workspaceFolder.uri, ...segments);
}

async function waitFor(
  condition: () => boolean,
  description: string
): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${description}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function closeEditor(): Promise<void> {
  const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs);
  if (tabs.length > 0) {
    await vscode.window.tabGroups.close(tabs);
  }
}

function visibleTabs(uri: vscode.Uri): vscode.Tab[] {
  const key = uri.toString(true);
  return vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter(
      (tab) =>
        tab.input instanceof vscode.TabInputText &&
        tab.input.uri.toString(true) === key
    );
}

function lifecycleTracker(events: string[]): DocumentTracker {
  return new DocumentTracker({
    opened(document) {
      events.push(`opened:${document.uri}`);
    },
    changed() {},
    saved() {},
    closed(document) {
      events.push(`closed:${document.uri}`);
    },
  });
}

async function startupFixture(
  trigger: 'onType' | 'onSave' = 'onType',
  debounceMs = 100,
  logger?: CoordinatorLogger
) {
  await closeEditor();
  const uri = fixtureUri('inferred', 'startup.ts');
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc, {preview: false});
  const route = Promise.withResolvers<void>();
  const acquire = Promise.withResolvers<void>();
  const counts = {routes: 0, projects: 0, publications: 0};
  const coordinator = new EditorAnalysisCoordinator({
    ...(logger && {logger}),
    settings: {
      trigger,
      debounceMs,
      maxWaitMs: Math.max(debounceMs, 500),
      collectTiming: false,
      maxResidentProjects: 1,
    },
    router: {
      async associate() {
        counts.routes++;
        await route.promise;
        return {
          key: project.id,
          kind: 'configured',
          project,
          currentDirectory: project.currentDirectory,
        };
      },
    },
    server: {
      current: () => true,
      disconnected: () => assert.fail('unexpected disconnect'),
      connection: {
        ...unexpectedStylesheets,
        disconnected: new AbortController().signal,
        async defaultProject() {
          return project;
        },
        async openProject() {
          counts.projects++;
          await acquire.promise;
          return candidate(
            new Map(
              vscode.workspace.textDocuments.map((d) => [
                d.fileName,
                d.getText(),
              ])
            )
          );
        },
        async refreshProject() {
          assert.fail('duplicate startup run');
        },
        async dispose() {},
      },
      output: {
        clear() {},
        publish() {
          counts.publications++;
          return {status: 'accepted'};
        },
      },
    },
  });
  let active: EditorAnalysisCoordinator | undefined;
  const startup = new FeatureStartup(() => active);
  const requester = new vscode.CancellationTokenSource();
  const offset = doc.getText().indexOf('counter');
  assert.ok(offset > 0);
  startup.connecting();
  return {
    doc,
    counts,
    coordinator,
    startup,
    route,
    acquire,
    first: (at = offset, token = requester.token) =>
      startup.owner(doc, at, token),
    connect() {
      active = coordinator;
      startup.ready();
    },
    async dispose() {
      startup.dispose();
      route.resolve();
      acquire.resolve();
      await coordinator.dispose();
      requester.dispose();
      await closeEditor();
    },
  };
}

suite('Editor document tracking and routing', () => {
  test('first requests wait for the same connection and document route without reviving stale work', async () => {
    const fixture = await startupFixture();
    const {coordinator, doc, counts, startup, first} = fixture;
    const cancelled = new vscode.CancellationTokenSource();
    try {
      assert.equal(first(1), undefined);
      assert.equal(first(doc.getText().length), undefined);
      const old = first();
      startup.connecting();
      assert.equal(await old, undefined);
      const one = first();
      const two = first(undefined, cancelled.token);
      assert.ok(one instanceof Promise);
      fixture.connect();
      const beforeTracking = first();
      assert.ok(beforeTracking instanceof Promise);
      coordinator.initialize();
      const three = first();
      assert.ok(three instanceof Promise);
      assert.equal(counts.routes, 1);
      cancelled.cancel();
      assert.equal(await two, undefined);
      let answered = false;
      void one.then(() => {
        answered = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      assert.ok(!answered);
      fixture.route.resolve();
      fixture.acquire.resolve();
      for (const result of [one, beforeTracking, three])
        assert.equal(await result, coordinator);
      await coordinator.idle();
      assert.equal(first(), coordinator);
      // The first association and the pre-acquisition ownership check.
      assert.deepEqual(counts, {routes: 2, projects: 1, publications: 1});
      assert.ok(coordinator.snapshot().runtimes[0]?.acceptedRevision);
    } finally {
      cancelled.dispose();
      await fixture.dispose();
    }
  });

  test('traces startup waiting once and keeps cancelled requests separate from the shared analysis', async () => {
    const entries: {
      event: string;
      fields: Readonly<Record<string, unknown>>;
    }[] = [];
    const logger = {
      debugEnabled: true,
      debugSession: Symbol(),
      normal() {},
      verbose() {},
      error() {},
      debug(event: string, fields: Readonly<Record<string, unknown>> = {}) {
        entries.push({event, fields});
      },
    };
    const fixture = await startupFixture('onType', 100, logger);
    const {coordinator, doc, counts} = fixture;
    let active: EditorAnalysisCoordinator | undefined;
    const providers = new LitProviders(() => active, logger);
    const token = new vscode.CancellationTokenSource();
    const cancelled = new vscode.CancellationTokenSource();
    const position = doc.positionAt(doc.getText().indexOf('counter'));
    const hover = (source = token) =>
      providers.hover.provideHover(doc, position, source.token);
    const observations = () =>
      entries.filter((e) => e.event === 'work.feature').map((e) => e.fields);
    try {
      providers.startup.connecting();
      const abandoned = hover();
      logger.debugSession = Symbol();
      const early = hover();
      const joining = new vscode.CancellationTokenSource();
      const waiting = hover(joining);
      const stopped = hover(cancelled);
      cancelled.cancel();
      await stopped;
      assert.deepEqual(
        observations().map((f) => f.outcome),
        ['cancelled']
      );
      active = coordinator;
      coordinator.initialize();
      providers.startup.ready();
      fixture.route.resolve();
      await waitFor(() => counts.projects === 1, 'first acquisition');
      joining.cancel();
      await waiting;
      joining.dispose();
      const other = new vscode.CancellationTokenSource();
      const tracked = hover(other);
      other.cancel();
      await tracked;
      other.dispose();
      await hover(cancelled);
      await providers.hover.provideHover(doc, doc.positionAt(1), token.token);
      fixture.acquire.resolve();
      await Promise.all([abandoned, early]);
      assert.equal(counts.publications, 1);
      const visits = observations();
      assert.deepEqual(
        visits.map((v) => v.outcome),
        [
          'cancelled',
          'cancelled',
          'cancelled',
          'cancelled',
          'skipped',
          'skipped',
        ]
      );
      const report = visits.at(-1)!;
      for (const field of ['project', 'run', 'revision']) {
        assert.equal(visits[0]?.[field], undefined);
        for (const row of visits.slice(1))
          assert.equal(row[field], report[field]);
      }
      // An untagged literal is ruled out by the first template analysis.
      assert.equal(report.outcome, 'skipped');
      assert.equal(report.kind, 'hover');
      assert.ok(report.run);
      // A disk notification may cancel an earlier attempt before publication.
      const accepted = entries.filter(
        (e) => e.event === 'work.analysis' && e.fields.outcome === 'accepted'
      );
      assert.equal(accepted.length, 1);
      const analysis = accepted[0].fields;
      assert.equal(report.run, analysis.id);
      assert.equal(report.project, analysis.project);
      assert.equal(report.revision, analysis.revision);
      assert.ok(typeof report.startupMs === 'number' && report.startupMs > 0);
      assert.ok(
        typeof report.responseMs === 'number' &&
          report.responseMs >= report.startupMs
      );
      assert.ok(!JSON.stringify(visits).includes('<x-counter'));
      await hover();
      assert.equal(observations().length, 7);
      assert.equal(observations().at(-1)?.startupMs, undefined);
    } finally {
      token.dispose();
      cancelled.dispose();
      providers.dispose();
      await fixture.dispose();
    }
  });

  test('a second visible file can supersede the first acquisition without losing the first request', async () => {
    const fixture = await startupFixture();
    const {coordinator, counts, first, doc} = fixture;
    try {
      const answer = first();
      assert.ok(answer instanceof Promise);
      let answered = false;
      void answer.then(() => {
        answered = true;
      });
      coordinator.initialize();
      fixture.connect();
      fixture.route.resolve();
      await waitFor(() => counts.projects === 1, 'first acquisition');
      const sibling = await vscode.workspace.openTextDocument(
        fixtureUri('inferred', 'index.ts')
      );
      await vscode.window.showTextDocument(sibling, {
        preview: false,
        viewColumn: vscode.ViewColumn.Two,
      });
      await waitFor(
        () => coordinator.snapshot().runtimes[0]?.openFiles.length === 2,
        'second association'
      );
      assert.ok(!answered);
      fixture.acquire.resolve();
      assert.equal(await answer, coordinator);
      assert.ok(coordinator.featureGuard(doc.uri)());
      await coordinator.idle();
      assert.equal(counts.projects, 2);
      assert.equal(counts.publications, 1);
    } finally {
      await fixture.dispose();
    }
  });

  test('a request after an edit promotes its first onType publication and respects nested literals', async () => {
    const fixture = await startupFixture('onType', 10000);
    const {coordinator, counts, first, doc} = fixture;
    const event = () => first(doc.getText().indexOf('@hide') + 1);
    try {
      const prior = event();
      assert.ok(prior instanceof Promise);
      const afterTag = first(doc.getText().indexOf('@ready') + 1);
      assert.ok(afterTag instanceof Promise);
      assert.equal(first(doc.getText().indexOf('=> name') + 4), undefined);
      assert.equal(first(doc.getText().lastIndexOf('.length') + 2), undefined);
      assert.equal(
        first(doc.getText().indexOf('value}></x-counter>') + 2),
        undefined
      );
      coordinator.initialize();
      fixture.connect();
      fixture.route.resolve();
      await waitFor(() => counts.projects === 1, 'first acquisition');
      const editor = vscode.window.visibleTextEditors.find(
        (e) => e.document === doc
      )!;
      assert.ok(
        await editor.edit((edit) => edit.insert(doc.positionAt(0), ' '))
      );
      assert.equal(await prior, undefined);
      assert.equal(await afterTag, undefined);
      const project = coordinator.initialOwner(doc.uri)!;
      assert.equal(first(doc.getText().lastIndexOf('.length') + 2), undefined);
      assert.equal(project.pending?.due, false);
      const cancel = new vscode.CancellationTokenSource();
      cancel.cancel();
      first(undefined, cancel.token);
      cancel.dispose();
      assert.equal(project.pending?.due, false);
      const answer = event();
      assert.equal(project.pending?.due, true);
      fixture.acquire.resolve();
      assert.equal(await answer, coordinator);
      assert.ok(coordinator.featureGuard(doc.uri)());
      assert.equal(counts.publications, 1);
    } finally {
      if (doc.isDirty)
        await vscode.commands.executeCommand('workbench.action.files.revert');
      await fixture.dispose();
    }
  });

  for (const reason of ['close', 'disconnect', 'edit'] as const) {
    test(
      'releases the first provider on ' + reason + ' during acquisition',
      async () => {
        const fixture = await startupFixture('onSave');
        const {coordinator, counts, first, startup, doc} = fixture;
        try {
          coordinator.initialize();
          fixture.connect();
          fixture.route.resolve();
          await waitFor(() => counts.projects === 1, 'acquisition');
          const answer = first();
          assert.ok(answer instanceof Promise);
          if (reason === 'close') await closeEditor();
          else if (reason === 'disconnect') startup.reset();
          else {
            const editor = vscode.window.visibleTextEditors.find(
              (e) => e.document === doc
            )!;
            assert.ok(
              await editor.edit((edit) => edit.insert(doc.positionAt(0), ' '))
            );
            assert.equal(first(), coordinator);
          }
          assert.equal(await answer, undefined);
          assert.equal(counts.publications, 0);
        } finally {
          if (doc.isDirty)
            await vscode.commands.executeCommand(
              'workbench.action.files.revert'
            );
          await fixture.dispose();
        }
      }
    );
  }

  test('tracks open, dirty, save, and close with URI versions', async () => {
    const uri = fixtureUri('app', 'index.ts');
    const original = Buffer.from(
      await vscode.workspace.fs.readFile(uri)
    ).toString();
    const events: string[] = [];
    let latest: TrackedDocument | undefined;
    const tracker = new DocumentTracker({
      opened(document) {
        events.push(`opened:${document.uri}`);
        latest = document;
      },
      changed(document) {
        events.push(`changed:${document.version}:${document.isDirty}`);
        latest = document;
      },
      saved(document) {
        events.push(`saved:${document.isDirty}`);
        latest = document;
      },
      closed(document) {
        events.push(`closed:${document.uri}`);
        latest = document;
      },
    });
    tracker.initialize();
    try {
      const document = await vscode.workspace.openTextDocument(uri);
      const editor = await vscode.window.showTextDocument(document);
      await waitFor(
        () => events.some((event) => event === `opened:${uri.toString(true)}`),
        `open event: ${events.join(', ')}`
      );

      const initialVersion = document.version;
      assert.equal(
        await editor.edit((edit) => {
          edit.insert(new vscode.Position(0, 0), '// unsaved\n');
        }),
        true
      );
      await waitFor(
        () => latest?.isDirty === true,
        `dirty event: ${events.join(', ')}`
      );
      const dirtyVersion = latest!.version;
      assert.ok(dirtyVersion > initialVersion);
      assert.equal(
        tracker.dirtyDocuments()[0]?.text.includes('// unsaved'),
        true
      );

      await document.save();
      await waitFor(
        () => events.includes('saved:false'),
        `save event: ${events.join(', ')}`
      );
      assert.equal(tracker.dirtyDocuments().length, 0);

      await vscode.window.showTextDocument(document);
      await vscode.commands.executeCommand(
        'workbench.action.revertAndCloseActiveEditor'
      );
      await waitFor(
        () => events.includes(`closed:${uri.toString(true)}`),
        `close event: ${events.join(', ')}; remaining=${vscode.workspace.textDocuments.map((document) => document.uri.toString(true)).join(',')}; tabs=${vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => tab.label)).join(',')}`
      );
      assert.equal(tracker.get(uri), undefined);
    } finally {
      tracker.dispose();
      await closeEditor();
      await restoreFile(uri, original);
    }
  });

  for (const trigger of ['onType', 'onSave'] as const) {
    test(`a missed model version refreshes once under ${trigger}`, async () => {
      await closeEditor();
      const uri = fixtureUri('app', 'index.ts');
      const document = await vscode.workspace.openTextDocument(uri);
      const editor = await vscode.window.showTextDocument(document);
      const output = new LitProviders(() => undefined);
      const attempts: string[] = [];
      const coordinator = new EditorAnalysisCoordinator({
        settings: {
          trigger,
          debounceMs: 1,
          maxWaitMs: 5,
          maxResidentProjects: 1,
          collectTiming: false,
        },
        router: {
          async associate() {
            return {
              kind: 'configured',
              key: project.id,
              project,
              currentDirectory: project.currentDirectory,
            };
          },
        },
        server: {
          current: () => true,
          disconnected: () => assert.fail('Unexpected disconnect'),
          connection: {
            ...unexpectedStylesheets,
            disconnected: new AbortController().signal,
            async defaultProject() {
              return project;
            },
            async openProject() {
              return candidate();
            },
            async refreshProject() {},
            async dispose() {},
          },
          output: {
            clear: (uris) => output.clear(uris),
            publish(...args) {
              const result = output.publish(...args);
              attempts.push(result.status);
              return result;
            },
          },
        },
      });
      try {
        assert.ok(
          await editor.edit((edit) =>
            edit.insert(new vscode.Position(0, 0), '// edit\n')
          )
        );
        coordinator.initialize();
        await coordinator.idle();
        const tracker = coordinator['tracker'];
        const tracked = tracker.get(uri)!;
        const runtime = coordinator['runtimes'].get(project.id)!;
        assert.ok(tracked && runtime);
        attempts.length = 0;
        // Simulate a missed content event at the publication boundary.
        tracked.version--;
        tracked.text = 'old';
        coordinator['scheduler'].schedule(runtime, true);
        await coordinator.idle();
        assert.equal(tracker.get(uri)?.version, document.version);
        assert.equal(tracker.get(uri)?.text, document.getText());
        tracker.refresh(tracked.uri);
        await coordinator.idle();
        assert.deepEqual(
          attempts,
          trigger === 'onSave' ? ['rejected'] : ['rejected', 'accepted']
        );
        assert.equal(runtime.deferred, trigger === 'onSave');
      } finally {
        await coordinator.dispose();
        output.dispose();
        await vscode.commands.executeCommand(
          'workbench.action.revertAndCloseActiveEditor'
        );
      }
    });
  }

  test('tracks only visible documents during initialization and background model opens', async () => {
    await closeEditor();
    const backgroundUri = fixtureUri('app', 'index.ts');
    const otherBackgroundUri = fixtureUri('inferred', 'index.ts');
    const visibleUri = fixtureUri('second', 'index.ts');
    await vscode.workspace.openTextDocument(backgroundUri);
    assert.equal(editorFile(), '');
    await vscode.window.showTextDocument(
      await vscode.workspace.openTextDocument(visibleUri),
      {preview: false}
    );
    const events: string[] = [];
    const tracker = lifecycleTracker(events);
    try {
      tracker.initialize();
      await waitFor(
        () => tracker.get(visibleUri) !== undefined,
        'visible document initialization'
      );
      assert.equal(tracker.get(backgroundUri), undefined);
      assert.equal(editorFile(), visibleUri.fsPath);
      assert.deepEqual(
        tracker.documents().map((document) => document.uri),
        [visibleUri.toString(true)]
      );

      await vscode.workspace.openTextDocument(otherBackgroundUri);
      assert.equal(tracker.get(otherBackgroundUri), undefined);
      assert.equal(events.length, 1);
    } finally {
      tracker.dispose();
      await closeEditor();
    }
  });

  test('resumes tracking when a retained model is reopened', async () => {
    await closeEditor();
    const uri = fixtureUri('app', 'index.ts');
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, {preview: false});
    const events: string[] = [];
    const tracker = lifecycleTracker(events);
    try {
      tracker.initialize();
      await waitFor(
        () =>
          events.filter((event) => event.startsWith('opened:')).length === 1,
        'initial open'
      );

      await vscode.window.tabGroups.close(visibleTabs(uri));
      await waitFor(
        () => tracker.get(uri) === undefined,
        'close before reopen'
      );
      assert.equal(vscode.workspace.textDocuments.includes(document), true);

      await vscode.window.showTextDocument(document, {preview: false});
      await waitFor(
        () =>
          events.filter((event) => event.startsWith('opened:')).length === 2,
        'retained model reopen'
      );
      assert.equal(tracker.get(uri)?.text, document.getText());
      assert.equal(tracker.get(uri)?.version, document.version);
    } finally {
      tracker.dispose();
      await closeEditor();
    }
  });

  test('keeps a document tracked until the last split tab closes', async () => {
    await closeEditor();
    const uri = fixtureUri('app', 'index.ts');
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, {preview: false});
    const events: string[] = [];
    const tracker = lifecycleTracker(events);
    try {
      tracker.initialize();
      await waitFor(() => tracker.get(uri) !== undefined, 'initial split open');
      await vscode.commands.executeCommand('workbench.action.splitEditor');
      await waitFor(() => visibleTabs(uri).length === 2, 'split editor');
      assert.equal(
        events.filter((event) => event.startsWith('opened:')).length,
        1
      );

      await vscode.window.tabGroups.close(visibleTabs(uri)[0]);
      await waitFor(() => visibleTabs(uri).length === 1, 'close one split');
      assert.equal(tracker.get(uri) !== undefined, true);
      assert.equal(
        events.filter((event) => event.startsWith('closed:')).length,
        0
      );

      await vscode.window.tabGroups.close(visibleTabs(uri)[0]);
      await waitFor(() => tracker.get(uri) === undefined, 'close last split');
      assert.equal(
        events.filter((event) => event.startsWith('closed:')).length,
        1
      );
    } finally {
      tracker.dispose();
      await closeEditor();
    }
  });

  test('routes separate configured projects and inferred fallback', async () => {
    const router = await SpawnedProjectRouter.create();
    const appUri = fixtureUri('app', 'index.ts');
    const secondUri = fixtureUri('second', 'index.ts');
    const inferredUri = fixtureUri('inferred', 'index.ts');
    const tracked = (uri: vscode.Uri): TrackedDocument => ({
      uri: uri.toString(true),
      fileName: uri.fsPath,
      version: 1,
      text: '',
      isDirty: false,
      ...(vscode.workspace.getWorkspaceFolder(uri)
        ? {
            workspaceFolder: vscode.workspace
              .getWorkspaceFolder(uri)!
              .uri.toString(true),
          }
        : {}),
    });

    const app = await router.associate(tracked(appUri));
    const second = await router.associate(tracked(secondUri));
    const inferred = await router.associate(tracked(inferredUri));
    assert.equal(app.kind, 'configured');
    assert.equal(second.kind, 'configured');
    assert.notEqual(app.key, second.key);
    assert.equal(app.configFileName, fixtureUri('app', 'tsconfig.json').fsPath);
    assert.equal(
      second.configFileName,
      fixtureUri('second', 'tsconfig.json').fsPath
    );
    assert.equal(inferred.kind, 'inferred');
    assert.equal(inferred.configFileName, undefined);
    assert.match(inferred.key, /^inferred:/);
  });
});
