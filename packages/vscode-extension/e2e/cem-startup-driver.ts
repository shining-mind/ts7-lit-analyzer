import assert from 'node:assert/strict';
import {realpath, writeFile} from 'node:fs/promises';
import {readFileSync, renameSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import * as vscode from 'vscode';
import type {ExtensionAPI, TypeScriptSDK} from 'typescript/vscode';
import type {TestHost} from '../test/helpers/host-api.js';

type Target = {
  tag: string;
  attribute: string;
  member: string;
  type: string;
  prefix: string;
};
type Handoff = {
  beforeProgram?: () => Promise<void>;
  beforeDiscovery?: () => Promise<void>;
  beforeDocumentation?: () => void;
};
declare global {
  var litCemHandoff: Handoff | undefined;
}
type ProviderResults = {
  'vscode.executeCompletionItemProvider': vscode.CompletionList;
  'vscode.executeHoverProvider': vscode.Hover[];
  'vscode.executeDefinitionProvider': vscode.DefinitionLink[];
};
function execute<K extends keyof ProviderResults>(
  command: K,
  ...args: unknown[]
): Thenable<ProviderResults[K]> {
  return vscode.commands.executeCommand(command, ...args);
}
const root = () => vscode.workspace.workspaceFolders![0].uri;
const {tag, attribute, member, type, prefix} = JSON.parse(
  process.env.LIT_CEM_TARGET!
) as Target;
const reports: Record<string, number[]> = {};
const sampler = Boolean(process.env.TS_API_TIMING_DIR);
const mode = process.env.LIT_CEM_MODE ?? '';
const variant = process.env.LIT_CEM_VARIANT ?? '';
const memory: Record<string, {heapUsed: number; rss: number}> = {};
const relativeTime = (time: number) =>
  performance.timeOrigin + time - Number(process.env.LIT_CEM_LAUNCH);

function checkpoint(name: string) {
  if (sampler) {
    const {heapUsed, rss} = process.memoryUsage();
    memory[name] = {heapUsed, rss};
  }
}

async function open(name: string) {
  const uri = vscode.Uri.joinPath(root(), name);
  const document = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(document, {preview: false});
  return document;
}

function expectProblems(name: string, uri: vscode.Uri, literal: string) {
  const result = Promise.withResolvers<{
    time: number;
    diagnostic: vscode.Diagnostic;
  }>();
  const expected = `Type '"${literal}"' is not assignable to '${type}'.`;
  const subscription = vscode.languages.onDidChangeDiagnostics((event) => {
    if (!event.uris.some((item) => item.fsPath === uri.fsPath)) return;
    const findings = vscode.languages
      .getDiagnostics(uri)
      .filter((d) => d.source === 'ts7-lit-analyzer');
    if (findings.length === 1 && findings[0].message === expected) {
      result.resolve({time: performance.now(), diagnostic: findings[0]});
    }
  });
  const timer = setTimeout(
    () =>
      result.reject(
        new Error(
          'Missing Problems entry: ' +
            expected +
            ' Observed: ' +
            JSON.stringify(vscode.languages.getDiagnostics(uri))
        )
      ),
    20000
  );
  const start = performance.now();
  return async (action: PromiseLike<vscode.TextDocument>) => {
    try {
      const [{time, diagnostic}, document] = await Promise.all([
        result.promise,
        action,
      ]);
      const at = document.getText().indexOf('.' + member) + 1;
      assert.equal(diagnostic.code, 'no-incompatible-type-binding');
      assert.equal(diagnostic.severity, vscode.DiagnosticSeverity.Error);
      assert.ok(
        diagnostic.range.isEqual(
          new vscode.Range(
            document.positionAt(at),
            document.positionAt(at + member.length)
          )
        )
      );
      reports[name] = [time - start];
      return time;
    } finally {
      clearTimeout(timer);
      subscription.dispose();
    }
  };
}

async function completion(document: vscode.TextDocument, name = attribute) {
  const text = document.getText();
  const opening = `<${tag} ${prefix}>`;
  const start = text.indexOf(opening) + tag.length + 2;
  assert.ok(text.includes(opening));
  const end = start + prefix.length;
  const deadline = performance.now() + 18000;
  do {
    const result = await execute(
      'vscode.executeCompletionItemProvider',
      document.uri,
      document.positionAt(end)
    );
    const expected = result?.items.find(
      (item) => item.label === name && item.insertText === name
    );
    assert.ok(!result?.items.some((item) => item.insertText === 'stale-alias'));
    if (variant === 'handoff' && name === attribute) {
      assert.ok(
        !result?.items.some((item) => item.insertText === 'appearance-preview')
      );
    }
    if (expected) {
      const range =
        expected.range &&
        ('replacing' in expected.range
          ? expected.range.replacing
          : expected.range);
      assert.ok(range);
      assert.ok(
        range.isEqual(
          new vscode.Range(document.positionAt(start), document.positionAt(end))
        )
      );
      const time = performance.now();
      const extension = vscode.extensions.getExtension<TestHost>(
        'ts7-lit-analyzer.ts7-lit-extension'
      );
      const coordinator = extension?.exports?.testing.coordinator();
      const runtime = coordinator?.runtimes.get(
        coordinator.associations.get(document.uri.toString(true)) ?? ''
      );
      if (
        mode === 'production' &&
        runtime?.startupMarkup &&
        !runtime.serverProject
      )
        (reports.launchToPreliminaryCompletion ??= []).push(relativeTime(time));
      return time;
    }
    await delay(15);
  } while (performance.now() < deadline);
  throw new Error('Missing attribute completion: ' + name);
}

function paused() {
  const entered = Promise.withResolvers<void>();
  const allowed = Promise.withResolvers<void>();
  return {
    wait() {
      entered.resolve();
      return allowed.promise;
    },
    entered: entered.promise,
    release: allowed.resolve,
  };
}

async function verifyHandoff(
  document: vscode.TextDocument,
  admission: ReturnType<typeof paused>,
  discovery: ReturnType<typeof paused>
) {
  const expiry = AbortSignal.timeout(10000);
  const reached = (gate: ReturnType<typeof paused>) =>
    Promise.race([
      gate.entered,
      delay(10000, undefined, {signal: expiry}).then(() =>
        assert.fail('CEM handoff gate not reached')
      ),
    ]);
  await reached(admission);
  const name = 'appearance-preview';
  let answered = false;
  const response = completion(document, name).then((time) => {
    answered = true;
    return time;
  });
  void response.catch(() => {});
  await delay(50);
  assert.equal(answered, false, 'A response requires the validated program');
  admission.release();
  await reached(discovery);
  await response;
  await checkManifestDocumentation(document);
  assert.deepEqual(
    vscode.languages
      .getDiagnostics(document.uri)
      .filter((item) => item.source === 'ts7-lit-analyzer'),
    []
  );
  discovery.release();
}

async function checkManifestDocumentation(
  document: vscode.TextDocument,
  verified = false
) {
  const text = document.getText();
  const start = text.indexOf('<' + tag) + 1;
  const hover = await execute(
    'vscode.executeHoverProvider',
    document.uri,
    document.positionAt(start + 1)
  );
  assert.ok(
    hover?.some(({contents}) =>
      contents.some((part) =>
        (typeof part === 'string' ? part : part.value).includes(
          'Manifest component description.'
        )
      )
    ),
    'Component hover should retain the manifest description'
  );
  const event = text.indexOf('@opened') + 1;
  assert.ok(event > 0);
  const choices = await execute(
    'vscode.executeCompletionItemProvider',
    document.uri,
    document.positionAt(event)
  );
  assert.ok(
    !choices?.items.some(({insertText}) => insertText === 'unrelatedEvent')
  );
  const opened = choices?.items.filter(
    ({label}) => (typeof label === 'string' ? label : label.label) === 'opened'
  );
  assert.equal(
    opened?.length,
    1,
    'Completion should retain the inherited documented event'
  );
  assert.equal(opened[0].detail, undefined);
  const eventHover = await execute(
    'vscode.executeHoverProvider',
    document.uri,
    document.positionAt(event + 1)
  );
  assert.ok(
    eventHover?.some(({contents}) =>
      contents.some((part) =>
        (typeof part === 'string' ? part : part.value).includes(
          'Inherited opening event.'
        )
      )
    )
  );
  if (verified) {
    const definitions = await execute(
      'vscode.executeDefinitionProvider',
      document.uri,
      document.positionAt(event + 1)
    );
    assert.deepEqual(definitions ?? [], []);
  }
}

function hoverHas(hover: vscode.Hover[] | undefined, prose: string) {
  return hover?.some(({contents}) =>
    contents.some((part) =>
      (typeof part === 'string' ? part : part.value).includes(prose)
    )
  );
}

async function checkIndexedBarrel(
  document: vscode.TextDocument,
  extension: vscode.Extension<TestHost>
) {
  const coordinator = extension.exports.testing.coordinator();
  const runtime = coordinator.runtimes.get(
    coordinator.associations.get(document.uri.toString(true)) ?? ''
  );
  assert.ok(runtime?.serverProject);
  const indexed = runtime.serverProject.current()?.byTagName('x-documented');
  assert.equal(
    indexed?.members.length,
    0,
    'Event-only markup must leave the class indexed before its tag hover'
  );
  const source = document.getText();
  const tagPosition = document.positionAt(source.indexOf('<x-documented') + 2);
  const eventPosition = document.positionAt(source.indexOf('@catalogued') + 2);
  const tagHover = () =>
    execute('vscode.executeHoverProvider', document.uri, tagPosition);
  assert.ok(hoverHas(await tagHover(), 'Event-only component description.'));
  assert.ok(
    hoverHas(
      await execute('vscode.executeHoverProvider', document.uri, eventPosition),
      'A copied event.'
    )
  );
  assert.ok(hoverHas(await tagHover(), 'Event-only component description.'));
}

async function checkReplacedDocumentation(document: vscode.TextDocument) {
  const barrel = process.env.LIT_CEM_VERIFY_BARREL === '1';
  const manifest = join(process.env.LIT_CEM_PACKAGE!, 'custom-elements.json');
  const original = readFileSync(manifest, 'utf8');
  const prose = barrel
    ? 'Inherited opening event.'
    : 'Manifest component description.';
  const modified = original.replace(
    prose,
    barrel ? 'Rewritten opening event.' : 'Modified component description.'
  );
  assert.notEqual(modified, original);
  assert.equal(modified.length, original.length);
  let replaced = false;
  const gates = globalThis.litCemHandoff;
  assert.ok(gates);
  gates.beforeDocumentation = () => {
    delete gates.beforeDocumentation;
    writeFileSync(manifest + '.next', modified);
    renameSync(manifest + '.next', manifest);
    replaced = true;
  };
  const text = document.getText();
  if (barrel) {
    const position = document.positionAt(text.indexOf('@opened') + 1);
    const completion = await execute(
      'vscode.executeCompletionItemProvider',
      document.uri,
      position
    );
    assert.ok(
      !completion?.items.some(({insertText}) => insertText === 'opened')
    );
  } else {
    const position = document.positionAt(text.indexOf('<x-direct') + 2);
    const hover = await execute(
      'vscode.executeHoverProvider',
      document.uri,
      position
    );
    assert.ok(!hoverHas(hover, prose));
  }
  assert.ok(
    replaced,
    'The fixture must replace the CEM while a documentation result is pending'
  );
}

export async function run() {
  // VS Code loads its test entry synchronously. Load the same native module
  // URL as the instrumented extension before starting the preload timer.
  const {
    sampleManifest,
  }: typeof import('../../../tests/helpers/declaration-metadata.js') =
    await import(
      new URL('../../../tests/helpers/declaration-metadata.ts', import.meta.url)
        .href
    );
  const {
    preloadManifest,
    runtimeWork,
  }: typeof import('./cem-startup-preload.js') = await import(
    new URL('./cem-startup-preload.ts', import.meta.url).href
  );

  reports.launchToDriver = [relativeTime(performance.now())];
  const native = vscode.extensions.getExtension<ExtensionAPI>(
    'TypeScriptTeam.native-preview'
  );
  const extension = vscode.extensions.getExtension<TestHost>(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  assert.ok(native && extension);
  assert.equal(vscode.version, '1.140.0');
  assert.equal(native.packageJSON.version, '1.0.2');
  const candidate = await beforeNative(
    native,
    extension,
    preloadManifest,
    sampleManifest
  );
  reports.launchToNativeActivation = [relativeTime(performance.now())];
  const sdks: TypeScriptSDK[] = [];
  const subscription = (await native.activate()).onLanguageServerInitialized(
    (sdk) => sdks.push(sdk)
  );
  const admission = paused();
  const discovery = paused();
  if (variant === 'handoff')
    globalThis.litCemHandoff = {
      beforeProgram: admission.wait,
      beforeDiscovery: discovery.wait,
    };
  try {
    checkpoint('beforeOpen');
    const measureFirst = expectProblems(
      'openToProblems',
      vscode.Uri.joinPath(root(), 'view.ts'),
      'bad'
    );
    const launch = performance.now();
    const first = open('view.ts');
    const ready =
      variant === 'handoff'
        ? first.then(async (document) => {
            await verifyHandoff(document, admission, discovery);
            return document;
          })
        : first;
    const problemsReady = measureFirst(first);
    const [problems, suggested] = await Promise.all([
      problemsReady,
      (variant === 'handoff'
        ? Promise.all([ready, problemsReady]).then(([document]) => document)
        : ready
      ).then((document) => completion(document)),
    ]);
    if (variant === 'handoff') {
      await checkManifestDocumentation(await first, true);
      await checkIndexedBarrel(await first, extension);
    }
    reports.launchToProblems = [relativeTime(problems)];
    reports.openToCompletion = [suggested - launch];
    reports.launchToCompletion = [relativeTime(suggested)];
    if (mode === 'production')
      reports.launchToVerifiedCompletion = [
        relativeTime(await completion(await first)),
      ];
    const api = extension.exports;
    await api.orchestration.idle();
    reports.openToSettled = [performance.now() - launch];
    checkpoint('firstSettled');

    const sdk = sdks.at(-1);
    assert.ok(sdk?.packageJsonPath);
    assert.equal(sdk?.version, '7.1.0-beta');
    assert.equal(
      await realpath(sdk.packageJsonPath),
      await realpath(join(process.env.LIT_CEM_SDK!, 'package.json'))
    );
    const document = await first;
    const coordinator = api.testing.coordinator();
    const runtime = coordinator.runtimes.get(
      coordinator.associations.get(document.uri.toString(true)) ?? ''
    );
    assert.ok(runtime?.serverProject);
    const registry = runtime.serverProject.current();
    assert.ok(registry);
    const confirmedAttributes = registry.byTagName(tag)?.declaration.attributes;
    assert.ok(
      confirmedAttributes?.some((candidate) => candidate.name === attribute)
    );
    assert.ok(confirmedAttributes);
    assert.ok(
      !confirmedAttributes.some((candidate) => candidate.name === 'stale-alias')
    );
    const peer = registry.byTagName('x-peer');
    assert.ok(peer, 'The independently included dependency must be indexed');
    assert.equal(
      peer.members.length,
      0,
      'Unused dependency must remain unenriched'
    );
    const inputs = runtime.serverProject.inputs();
    assert.ok(inputs);
    const manifestWork = api.testing.manifestProbe;
    if (sampler && ['present', 'without'].includes(mode)) {
      assert.ok(manifestWork);
      if (mode === 'present') {
        assert.ok(
          manifestWork.parses > 0,
          'The advertised manifest must be parsed'
        );
        if (tag === 'md-filled-button')
          assert.ok(manifestWork.bytes > 1_048_576);
      } else {
        assert.deepEqual(manifestWork, {
          reads: 0,
          bytes: 0,
          parses: 0,
          reused: 0,
        });
      }
    }
    if (['current', 'early', 'css'].includes(mode)) {
      assert.ok(manifestWork);
      assert.equal(
        manifestWork,
        runtimeWork,
        'Probe must share the bundle handoff'
      );
      const reused =
        mode === 'early' && ['valid', 'partial', 'stale'].includes(variant);
      assert.equal(manifestWork.reused, Number(reused));
      if (variant !== 'missing') {
        assert.ok(manifestWork.reads > 0);
        assert.ok(manifestWork.parses > 0 || reused);
      }
    }
    const observations = {
      roots: inputs.roots.length,
      programSources: inputs.sources.length,
      components: registry.components().length,
      manifestInputs: (inputs.metadataFiles ?? []).filter((name) =>
        name.endsWith('/custom-elements.json')
      ).length,
      metadataInputs: (inputs.metadataFiles ?? []).length,
      ...(manifestWork && {
        manifestReads: manifestWork.reads,
        manifestParses: manifestWork.parses,
        manifestReadBytes: manifestWork.bytes,
        manifestReused: manifestWork.reused,
      }),
      ...(candidate && {
        preloadReads: candidate.work.reads,
        preloadParses: candidate.work.parses,
        preloadBytes: candidate.work.bytes,
        preliminaryTags: candidate.components.size,
        preliminaryAttribute: Number(
          candidate.components.get(tag)?.has(attribute) ?? false
        ),
        cssVariables: candidate.variables.size,
      }),
    };

    const measureSecond = expectProblems(
      'secondOpenToProblems',
      vscode.Uri.joinPath(root(), 'view1.ts'),
      'second'
    );
    await measureSecond(open('view1.ts'));

    async function editLiteral(
      name: string,
      from: string,
      to: string,
      extractAs?: string
    ) {
      const edit = new vscode.WorkspaceEdit();
      const literal = `'${from}'`;
      const start = document.getText().indexOf(literal);
      assert.ok(start >= 0);
      if (extractAs) {
        edit.insert(
          document.uri,
          document.positionAt(0),
          `export const ${extractAs} = '${to}';\n`
        );
      }
      edit.replace(
        document.uri,
        new vscode.Range(
          document.positionAt(start),
          document.positionAt(start + literal.length)
        ),
        extractAs ?? `'${to}'`
      );
      const measure = expectProblems(name, document.uri, to);
      await measure(
        vscode.workspace.applyEdit(edit).then((applied) => {
          assert.ok(applied);
          return document;
        })
      );
      await api.orchestration.idle();
    }

    await editLiteral('editToProblems', 'bad', 'new');
    checkpoint('afterEdit');
    reports.warmCompletion = [];
    for (let index = 0; index < 20; index++) {
      const start = performance.now();
      reports.warmCompletion.push((await completion(document)) - start);
    }
    if (variant === 'handoff') {
      await editLiteral('extractToProblems', 'new', 'selected', 'selection');
      // Only the exported value changes. The template and both imports stay put.
      await editLiteral('semanticEditToProblems', 'selected', 'changed');
      await checkManifestDocumentation(document, true);
      await checkReplacedDocumentation(document);
    }

    await writeFile(
      process.env.LIT_CEM_REPORT!,
      JSON.stringify({reports, pid: process.pid, observations, memory})
    );
  } finally {
    admission.release();
    discovery.release();
    Reflect.deleteProperty(globalThis, 'litCemHandoff');
    subscription.dispose();
  }
}

async function beforeNative(
  native: vscode.Extension<ExtensionAPI>,
  extension: vscode.Extension<TestHost>,
  preloadManifest: typeof import('./cem-startup-preload.js').preloadManifest,
  sampleManifest: typeof import('../../../tests/helpers/declaration-metadata.js').sampleManifest
) {
  if (mode !== 'early' && mode !== 'css' && mode !== 'current') return;
  assert.equal(
    native.isActive,
    false,
    'Native Preview must start after the candidate phase'
  );
  assert.equal(
    extension.isActive,
    false,
    'Analyzer must not activate during the candidate phase'
  );
  checkpoint('beforePreload');
  const start = performance.now();
  const candidate =
    mode === 'current'
      ? {
          components: new Map(),
          variables: new Set(),
          work: {reads: 0, bytes: 0, parses: 0},
        }
      : preloadManifest(process.env.LIT_CEM_PACKAGE!, mode);
  reports.preloadPhase = [performance.now() - start];
  checkpoint('afterPreload');
  if (mode === 'early') {
    const names = candidate.components.get(tag);
    if (variant === 'stale') {
      assert.deepEqual(names, new Set(['stale-alias']));
    } else if (['missing', 'malformed', 'partial'].includes(variant)) {
      assert.equal(names, undefined);
    } else {
      assert.ok(
        names?.has(attribute),
        'CEM attribute must be visible before TS7 starts'
      );
    }
  }
  if (tag === 'md-filled-button' && mode !== 'current') {
    assert.equal(candidate.variables.size, 59);
    assert.ok(candidate.variables.has('--container-color'));
  }
  if (variant === 'replaced') {
    await writeFile(
      join(process.env.LIT_CEM_PACKAGE!, 'custom-elements.json'),
      JSON.stringify(sampleManifest('stale-alias'))
    );
  }
  assert.equal(native.isActive, false);
  return candidate;
}
