import {suite, test} from 'vitest';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import type {ServerConnection} from '@ts7-lit-analyzer/analyzer-core/server';
import type {TypeScriptSDK} from 'typescript/vscode';
import {EventEmitter} from 'vscode';
import {
  checkSDK,
  NativeConnection,
  type ConnectionState,
} from '../host/native-connection.js';
import {transportFailed} from '../host/transport.js';
import {NativeProjectRouter} from '../host/native-project-router.js';

function sdk(version: string, open = async () => 'test-pipe'): TypeScriptSDK {
  return {
    version,
    packageJsonPath: undefined,
    isCurrent: () => true,
    initializeAPIConnection: open,
    async importModule() {
      throw new Error('SDK imports are not expected.');
    },
  };
}

function fixture(connect: (pipe: string) => Promise<ServerConnection>) {
  const events = new EventEmitter<TypeScriptSDK>();
  const states: ConnectionState[] = [];
  const failure = Promise.withResolvers<void>();
  const owner = new NativeConnection(
    {onLanguageServerInitialized: events.event},
    () => '/workspace/app.ts',
    (state) => {
      states.push(state);
      if (state.status === 'unavailable') failure.resolve();
    },
    connect
  );
  return {events, states, owner, unavailable: failure.promise};
}

function client(): ServerConnection & {closed: number} {
  return {
    closed: 0,
    disconnected: new AbortController().signal,
    async defaultProject() {
      return {id: 'inferred', currentDirectory: '/workspace'};
    },
    async refreshProject() {
      throw new Error('No refresh expected');
    },
    async openProject() {
      throw new Error('No project expected');
    },
    async openStylesheetProject() {
      throw new Error('No stylesheet project expected');
    },
    async refreshStylesheetProject() {
      throw new Error('No stylesheet refresh expected');
    },
    async dispose() {
      this.closed++;
    },
  };
}

suite('Native-preview connection', () => {
  test('resumes a waiting SDK on the first editor model only once', async () => {
    const events = new EventEmitter<TypeScriptSDK>();
    const current = client();
    let file = '';
    let connections = 0;
    const owner = new NativeConnection(
      {onLanguageServerInitialized: events.event},
      () => file,
      () => {},
      async () => {
        connections++;
        return current;
      }
    );
    try {
      events.fire(sdk('7.1.0-beta'));
      await tick();
      owner.resume();
      assert.equal(connections, 0);
      file = '/workspace/active.ts';
      owner.resume();
      owner.resume();
      await tick();
      assert.equal(owner.current(), current);
      assert.equal(connections, 1);
    } finally {
      await owner.dispose();
      events.dispose();
    }
  });

  test('stylesheet demand does not establish template readiness', async () => {
    const events = new EventEmitter<TypeScriptSDK>();
    const current = client();
    const states: string[] = [];
    let file = '';
    let checks = 0;
    current.defaultProject = async () => {
      checks++;
      return {id: 'app', currentDirectory: '/workspace'};
    };
    const owner = new NativeConnection(
      {onLanguageServerInitialized: events.event},
      () => file,
      ({status}) => states.push(status),
      async () => current,
      () => true
    );
    try {
      events.fire(sdk('7.1.0-beta'));
      await tick();
      assert.equal(states.at(-1), 'stylesheet');
      assert.equal(checks, 0);
      file = '/workspace/app.ts';
      owner.resume();
      owner.resume();
      await tick();
      assert.equal(states.at(-1), 'ready');
      assert.equal(checks, 1);
    } finally {
      await owner.dispose();
      events.dispose();
    }
  });

  test('only treats transport errors as disconnects', () => {
    const wrapped = new Error('RPC failed', {
      cause: Object.assign(new Error(), {code: -32099}),
    });
    assert.ok(transportFailed(wrapped));
    assert.ok(
      transportFailed(Object.assign(new Error(), {code: 'ECONNRESET'}))
    );
    assert.ok(
      !transportFailed(Object.assign(new Error('Invalid project'), {code: 1}))
    );
    const cycle = new Error('Connection is closed.');
    cycle.cause = new Error('Not a socket failure', {cause: cycle});
    assert.ok(!transportFailed(cycle));
  });

  test('uses SemVer precedence including prereleases and build metadata', () => {
    for (const version of [
      undefined,
      null,
      '',
      'unknown',
      '7.0.2',
      '7.1.0-alpha',
      '7.1.0-01',
      'v7.1.0',
      ' 7.1.0',
    ]) {
      assert.throws(() => checkSDK(version), /7\.1\.0-beta/);
    }
    for (const version of [
      '7.1.0-beta',
      '7.1.0-beta+test',
      '7.1.0-beta.2',
      '7.1.0',
      '7.2.0-alpha',
      '7.10.0',
      '8.0.0',
    ]) {
      checkSDK(version);
    }
  });

  test('replaces a closed pipe without a new SDK event and bounds repeated losses', async () => {
    const losses = Array.from({length: 5}, () => new AbortController());
    const clients = losses.map((loss) => ({
      ...client(),
      disconnected: loss.signal,
    }));
    let opened = 0;
    const {events, owner, states} = fixture(async () => clients[opened++]!);
    const current = sdk('7.1.0-beta');
    try {
      events.fire(current);
      for (let i = 0; i < 4; i++) {
        await tick();
        assert.equal(owner.current(), clients[i]);
        losses[i]!.abort();
        assert.equal(owner.current(), undefined);
      }
      await tick();
      assert.equal(opened, 4);
      assert.equal(states.at(-1)?.status, 'unavailable');
      assert.ok(clients.slice(0, 4).every((c) => c.closed === 1));
      events.fire(current);
      await tick();
      assert.equal(owner.current(), clients[4]);
    } finally {
      await owner.dispose();
      events.dispose();
    }
  });

  test('reconnects before old disposal completes and drains both epochs at shutdown', async () => {
    const slow = client();
    const next = client();
    const release = Promise.withResolvers<void>();
    slow.dispose = async () => {
      slow.closed++;
      await release.promise;
    };
    const {events, owner} = fixture(async () => (slow.closed ? next : slow));
    try {
      events.fire(sdk('7.1.0-beta'));
      await tick();
      assert.equal(owner.current(), slow);
      events.fire(sdk('7.1.0-beta'));
      await tick();
      assert.equal(owner.current(), next);
      let done = false;
      const closing = owner.dispose().then(() => {
        done = true;
      });
      await tick();
      assert.equal(done, false);
      release.resolve();
      await closing;
      assert.deepEqual([slow.closed, next.closed], [1, 1]);
    } finally {
      release.resolve();
      await owner.dispose();
      events.dispose();
    }
  });

  test('rejects a downgrade before pipe creation, recovers and ignores obsolete disconnects', async () => {
    const clients = [client(), client(), client()];
    let opened = 0;
    const {events, states, owner} = fixture(async () => clients[opened++]!);
    const previous = clients[0]!;
    try {
      events.fire(sdk('7.1.0-beta'));
      await tick();
      assert.equal(owner.current(), previous);
      let attempted = false;
      events.fire(
        sdk('7.0.2', async () => {
          attempted = true;
          return 'old';
        })
      );
      assert.equal(owner.current(), undefined);
      await tick();
      assert.equal(previous.closed, 1);
      assert.equal(attempted, false);
      const rejected = states.at(-1);
      assert.ok(rejected?.status === 'unavailable');
      assert.match(
        rejected.message,
        /7\.0\.2.*7\.1\.0-beta.*js\/ts\.tsdk\.path/
      );
      events.fire(sdk('7.1.0'));
      await tick();
      assert.equal(owner.current(), clients[1]);
      owner.disconnected(previous);
      assert.equal(owner.current(), clients[1]);
      owner.disconnected(clients[1]!);
      await tick();
      assert.equal(owner.current(), clients[2]);
    } finally {
      await Promise.all([owner.dispose(), owner.dispose()]);
      events.fire(sdk('7.1.0'));
      events.dispose();
    }
    assert.deepEqual(
      clients.map((item) => item.closed),
      [1, 1, 1]
    );
    assert.equal(opened, 3);
  });

  test('limits retries on an incompatible protocol without exposing the pipe', async () => {
    let calls = 0;
    const {events, states, owner, unavailable} = fixture(async (pipe) => {
      assert.equal(pipe, 'test-pipe');
      calls++;
      throw new Error('private pipe data');
    });
    try {
      events.fire(sdk('7.2.0'));
      await unavailable;
      assert.equal(calls, 3);
      assert.ok(states.every((state) => state.status !== 'ready'));
      assert.equal(owner.current(), undefined);
      assert.doesNotMatch(JSON.stringify(states), /private pipe data/);
    } finally {
      await owner.dispose();
      events.dispose();
    }
  });

  test('requires a project for the open file and retires every failed candidate', async () => {
    const attempts = [client(), client(), client()];
    const files: string[] = [];
    let index = 0;
    const {events, states, owner, unavailable} = fixture(async () => {
      const candidate = attempts[index++]!;
      candidate.defaultProject = async (fileName) => {
        files.push(fileName);
        if (index === 1) throw new Error('incompatible project lookup');
        return undefined;
      };
      return candidate;
    });

    try {
      events.fire(sdk('7.1.0-beta'));
      await unavailable;
      assert.deepEqual(files, Array(3).fill('/workspace/app.ts'));
      assert.equal(owner.current(), undefined);
      assert.ok(states.every((state) => state.status !== 'ready'));
    } finally {
      await owner.dispose();
      events.dispose();
    }
    assert.deepEqual(
      attempts.map((candidate) => candidate.closed),
      [1, 1, 1]
    );
  });

  test('a project lookup that finishes after restart cannot publish readiness', async () => {
    const first = client();
    const next = client();
    const gate = Promise.withResolvers<void>();
    let opened = 0;
    first.defaultProject = async () => {
      await gate.promise;
      return {id: 'obsolete', currentDirectory: '/workspace'};
    };
    const {events, states, owner} = fixture(async () =>
      opened++ ? next : first
    );
    const server = sdk('7.1.0-beta');

    try {
      events.fire(server);
      await tick();
      assert.equal(owner.current(), undefined);
      events.fire(server);
      await tick();
      assert.equal(owner.current(), next);
      gate.resolve();
      await tick();
      assert.equal(first.closed, 1);
      assert.equal(owner.current(), next);
      assert.equal(
        states.filter((state) => state.status === 'ready').length,
        1
      );
    } finally {
      gate.resolve();
      await owner.dispose();
      events.dispose();
    }
    assert.equal(next.closed, 1);
  });

  test('a late handshake cannot replace a restarted connection or escape shutdown', async () => {
    const late = Promise.withResolvers<ServerConnection>();
    const last = Promise.withResolvers<ServerConnection>();
    const clients = [client(), client(), client()];
    let index = 0;
    const {events, states, owner} = fixture(
      async () => [late.promise, clients[1]!, last.promise][index++]!
    );
    const server = sdk('7.1.0-beta');
    try {
      events.fire(server);
      await tick();
      events.fire(server);
      await tick();
      late.resolve(clients[0]!);
      await tick();
      assert.equal(owner.current(), clients[1]);
      assert.equal(clients[0]!.closed, 1);
      events.fire(server);
      await tick();
      const closing = owner.dispose();
      last.resolve(clients[2]!);
      await closing;
      assert.deepEqual(
        clients.map((item) => item.closed),
        [1, 1, 1]
      );
      assert.equal(states.filter((s) => s.status === 'ready').length, 1);
      assert.equal(owner.current(), undefined);
    } finally {
      late.resolve(clients[0]!);
      last.resolve(clients[2]!);
      await owner.dispose();
      events.dispose();
    }
  });

  test('isolates workspace identities and ignores a stale route', async () => {
    let current = client();
    const router = new NativeProjectRouter({current: () => current});
    const document = {
      fileName: '/workspace/app.ts',
      version: 1,
      isDirty: false,
      text: '',
      uri: 'file:///workspace/app.ts',
    };
    const a = await router.associate({
      ...document,
      workspaceFolder: 'file:///a',
    });
    const b = await router.associate({
      ...document,
      workspaceFolder: 'file:///b',
    });
    assert.equal(a.kind, 'inferred');
    assert.equal(a.configFileName, undefined);
    assert.notEqual(a.key, b.key);
    const pending = router.associate(document);
    current = client();
    await assert.rejects(pending, /superseded/);
    current.defaultProject = async () => ({
      id: 'selected',
      currentDirectory: '/far',
      configFileName: '/far/tsconfig.app.json',
    });
    const next = await router.associate({
      ...document,
      workspaceFolder: 'file:///a',
    });
    assert.notEqual(a.key, next.key);
    assert.equal(next.configFileName, '/far/tsconfig.app.json');
  });
});
