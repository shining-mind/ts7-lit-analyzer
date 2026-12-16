import assert from 'node:assert/strict';
import type {
  ServerConnection,
  ServerProject,
} from '@ts7-lit-analyzer/analyzer-core/server';
import {
  CancellationTokenSource,
  commands,
  Uri,
  type Hover,
  type HoverProvider,
  type TextDocument,
} from 'vscode';
import type {ExtensionApi} from '../index.js';

interface TestHost extends ExtensionApi {
  testing: {
    hover: HoverProvider;
    connection(): ServerConnection | undefined;
  };
}

function checkNoProperty(hovers: Hover[]) {
  assert.ok(
    !hovers.some((hover) =>
      hover.contents.some(
        (value) => typeof value !== 'string' && value.value.includes('count: ')
      )
    ),
    'An obsolete property hover reached VS Code'
  );
}

function pause() {
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  return {
    entered: started.promise,
    release: resume.resolve,
    wait() {
      started.resolve();
      return resume.promise;
    },
  };
}

/** Delay delivery of a real server snapshot and real hover results. No synthetic types or provider responses. */
export async function verifyRaces(
  host: TestHost,
  app: TextDocument,
  component: TextDocument,
  changeType: (from: string, to: string) => Promise<void>,
  checkFresh: (type: string) => Promise<void>,
  noFindings: () => boolean
) {
  await host.orchestration.idle();
  const {testing, orchestration} = host;
  const connection = testing.connection();
  assert.ok(connection);
  const position = app.positionAt(app.getText().indexOf('.count') + 2);
  const request = () =>
    commands.executeCommand<Hover[]>(
      'vscode.executeHoverProvider',
      app.uri,
      position
    );
  const association = await connection.defaultProject(app.fileName);
  assert.ok(association);
  const state = orchestration.snapshot();
  const key = state.documents.find(
    (d) => d.uri === app.uri.toString(true)
  )?.projectKey;
  const scope = state.runtimes
    .find((r) => r.key === key)
    ?.openFiles.map((uri) => Uri.parse(uri).fsPath);
  assert.ok(scope && scope.includes(app.fileName));
  const refresh = connection.refreshProject.bind(connection);
  const retry = pause();
  let attempts = 0;
  let accepted: ServerProject | undefined;
  connection.refreshProject = async (resident, files, signal, options) => {
    if (!files.includes(app.fileName))
      return refresh(resident, files, signal, options);
    attempts++;
    if (attempts === 1) {
      // Force one lagging comparison on a real canonical lease while keeping
      // the previous resident view available for the retry.
      const expected = new Map(options?.expected);
      expected.set(
        component.fileName,
        component.getText() + ' // newer editor revision'
      );
      const previous = resident.current();
      try {
        await refresh(resident, files, signal, {...options, expected});
        assert.fail('Expected a synchronization mismatch');
      } finally {
        assert.equal(resident.current(), previous);
      }
    }
    if (attempts === 2) await retry.wait();
    await refresh(resident, files, signal, options);
    accepted = resident;
  };
  try {
    await changeType('number', 'string');
    await retry.entered;
    assert.ok(noFindings(), 'Stale diagnostics survived synchronization lag');
    retry.release();
    await checkFresh('string');
    await orchestration.idle();
    assert.ok(attempts >= 2);
  } finally {
    retry.release();
    connection.refreshProject = refresh;
  }

  assert.ok(accepted);
  const templates = accepted.templates;
  const hover = templates.hoverProperty.bind(templates);
  for (const reason of ['cancel', 'edit']) {
    const gate = pause();
    const token = new CancellationTokenSource();
    templates.hoverProperty = async (...args) => {
      const result = await hover(...args);
      if (args[0] === app.fileName) {
        assert.equal(result?.typeText, 'string');
        await gate.wait();
      }
      return result;
    };
    try {
      if (reason === 'cancel') {
        const response = testing.hover.provideHover(app, position, token.token);
        await gate.entered;
        token.cancel();
        assert.equal(await response, undefined);
      } else {
        const response = request();
        await gate.entered;
        await changeType('string', 'boolean');
        gate.release();
        checkNoProperty(await response);
      }
    } finally {
      gate.release();
      templates.hoverProperty = hover;
      token.dispose();
    }
    await orchestration.idle();
  }
  await checkFresh('boolean');
  await changeType('boolean', 'string');
  await checkFresh('string');
  console.log('Canonical lag, cancellation and late hover rejection passed');
}

export async function interruptRequest(
  host: TestHost,
  app: TextDocument,
  trigger: () => Promise<void>,
  restart: boolean
) {
  const {testing, orchestration} = host;
  await orchestration.idle();
  const connection = testing.connection();
  assert.ok(connection);
  const original = connection.refreshProject.bind(connection);
  const gate = pause();
  connection.refreshProject = async (...args) => {
    const candidate = await original(...args);
    if (args[1].includes(app.fileName)) await gate.wait();
    return candidate;
  };
  const provider = testing.hover;
  const provide = provider.provideHover;
  const started = Promise.withResolvers<void>();
  provider.provideHover = function (...args) {
    const result = provide.apply(this, args);
    if (args[0].uri.toString() === app.uri.toString()) started.resolve();
    return result;
  };
  try {
    await trigger();
    const pending = commands.executeCommand<Hover[]>(
      'vscode.executeHoverProvider',
      app.uri,
      app.positionAt(app.getText().indexOf('.count') + 1)
    );
    await Promise.all([gate.entered, started.promise]);
    assert.ok(orchestration.snapshot().executing);
    if (restart)
      await commands.executeCommand('typescript.native-preview.restart');
    else await connection.dispose({disconnected: true});
    checkNoProperty(await pending);
    assert.notEqual(testing.connection(), connection);
  } finally {
    gate.release();
    provider.provideHover = provide;
    connection.refreshProject = original;
  }
}
