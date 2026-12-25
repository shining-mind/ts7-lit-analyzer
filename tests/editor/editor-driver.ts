import {checkHover, checkDefinition, savedProblems} from './provider-checks.js';
import {problemLine} from './problem-line.js';
import {waitForWorkspaceWatcher} from './workspace-watcher.js';
import assert from 'node:assert/strict';
import {readFile, writeFile, rename, symlink} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import * as vscode from 'vscode';
import {
  consumers,
  counterFile,
  counterReplacements,
  expectedProblems,
  replaceCounter,
} from '../scenarios/catalog.js';
import {
  execute,
  type TestHost,
} from '../../packages/vscode-extension/test/helpers/host-api.js';
import type {ProjectRuntime} from '../../packages/vscode-extension/src/host/project-runtime.js';
import {verifyActions} from '../../packages/vscode-extension/test/helpers/verify-actions.js';
import {
  completionLabel,
  change,
  findings,
  open,
  until,
} from '../../packages/vscode-extension/e2e/providers.js';

function at(doc: vscode.TextDocument, snippet: string, name: string) {
  const text = doc.getText();
  const offset = text.indexOf(snippet);
  const delta = snippet.indexOf(name);
  assert.ok(offset >= 0 && delta >= 0, snippet);
  return doc.positionAt(offset + delta);
}
async function names(doc: vscode.TextDocument, snippet: string) {
  const list = await execute(
    'vscode.executeCompletionItemProvider',
    doc.uri,
    at(doc, snippet, '>')
  );
  return list.items.map(completionLabel);
}
async function checkLink(
  doc: vscode.TextDocument,
  snippet: string,
  name: string,
  file: string,
  target: string,
  expected = name
) {
  const links = await execute(
    'vscode.executeDefinitionProvider',
    doc.uri,
    at(doc, snippet, name)
  );
  return checkDefinition(links, name, file, target, expected);
}

function line(doc: vscode.TextDocument) {
  const problems = findings(doc);
  assert.equal(problems.length, 1);
  return problemLine(doc, problems[0]);
}
function selected(doc: vscode.TextDocument) {
  return findings(doc)
    .map((item) => {
      assert.equal(item.code, 'no-incompatible-type-binding');
      return doc.getText(item.range);
    })
    .sort();
}

async function hover(
  doc: vscode.TextDocument,
  snippet: string,
  name: string,
  ...matches: RegExp[]
) {
  const hovers = await execute(
    'vscode.executeHoverProvider',
    doc.uri,
    at(doc, snippet, name)
  );
  checkHover(hovers, name, ...matches);
}

async function choices(
  doc: vscode.TextDocument,
  snippet: string,
  prefix: string
) {
  const pos = at(doc, snippet, prefix);
  const position = doc.positionAt(doc.offsetAt(pos) + prefix.length);
  const {items} = await execute(
    'vscode.executeCompletionItemProvider',
    doc.uri,
    position
  );
  return items.filter(
    (item) => item.range && typeof item.insertText === 'string'
  );
}

function suggestion(
  doc: vscode.TextDocument,
  items: vscode.CompletionItem[],
  label: string,
  expectedText = label
) {
  const matches = items.filter((item) => completionLabel(item) === label);
  assert.equal(
    matches.length,
    1,
    JSON.stringify([label, items.slice(0, 20).map((item) => item.label)])
  );
  const [item] = matches;
  assert.ok(item.range);
  const span =
    item.range instanceof vscode.Range ? item.range : item.range.replacing;
  assert.equal(typeof item.insertText, 'string');
  assert.equal(doc.getText(span), expectedText, label);
  assert.equal(item.insertText, label, label);
  assert.ok(item.sortText);
  return item as vscode.CompletionItem & {
    range: vscode.Range | {inserting: vscode.Range; replacing: vscode.Range};
    insertText: string;
    sortText: string;
  };
}

interface WorkEntry {
  event: string;
  id?: number;
  eventId?: number;
  run?: number;
  file?: string;
  version?: number;
  action?: string;
  project?: string;
  outcome?: string;
  kind?: string;
  counts?: Record<string, number> | null;
  events?: number[];
  checked?: string[];
  decisions?: string[];
  kept?: number;
  waitingMs?: number;
  executionMs?: number;
}

function assertAnalysis(entry: WorkEntry): asserts entry is WorkEntry & {
  counts: Record<string, number>;
  checked: string[];
  decisions: string[];
  events: number[];
  executionMs: number;
  waitingMs: number;
} {
  assert.ok(entry.counts);
  assert.ok(entry.checked);
  assert.ok(entry.decisions);
  assert.ok(entry.events);
  assert.ok(entry.executionMs !== undefined);
  assert.ok(entry.waitingMs !== undefined);
}

const base = 'packages/headless/src/base.ts';
const badgeType = 'node_modules/@demo/badges/dist/badge.d.ts';

async function verifyPackages(
  filters: vscode.TextDocument,
  results: vscode.TextDocument,
  entries: WorkEntry[]
) {
  const popover = await names(filters, '<x-popover >');
  const badge = await names(filters, '<x-badge >');
  assert.deepEqual(popover.slice(0, 4), [
    'arrow',
    'modeless',
    'placement',
    'trigger',
  ]);
  for (const value of ['side', 'internal', 'stale-side', 'open'])
    assert.ok(!popover.includes(value), value);
  assert.ok(badge.includes('badge-label'));
  const toggles = await choices(filters, '?arrow=', '?');
  for (const name of ['arrow', 'modeless'])
    suggestion(filters, toggles, name, 'arrow');
  assert.ok(
    !toggles.some((item) =>
      ['trigger', 'internal'].includes(completionLabel(item))
    )
  );
  const properties = await choices(filters, '.trigger=', '.tr');
  const own = suggestion(filters, properties, 'open', 'trigger');
  for (const key of ['side', 'trigger', 'internal']) {
    assert.ok(
      own.sortText < suggestion(filters, properties, key, 'trigger').sortText
    );
  }
  const events = await choices(filters, '@hide=', '@');
  const custom = suggestion(filters, events, 'position-updated', 'hide');
  // A documented declaration supplies a name and a description. The
  // installed JS dispatch is outside this checker program.
  assert.equal(custom.detail, undefined);
  assert.ok(typeof custom.label !== 'string');
  assert.equal(custom.label.label, 'position-updated');
  assert.equal(custom.label.description, 'x-popover · CustomEvent<void>');
  assert.ok(custom.documentation && typeof custom.documentation !== 'string');
  assert.ok(custom.documentation.value.includes('Position changed.'));
  assert.equal(suggestion(filters, events, 'abort', 'hide').label, 'abort');
  assert.ok(
    custom.sortText < suggestion(filters, events, 'abort', 'hide').sortText
  );
  assert.ok(suggestion(filters, events, 'hide').sortText < custom.sortText);
  for (const [name, value, choicesExpected] of [
    ['trigger', 'click', ['click', 'manual']],
    ['placement', 'top', ['top', 'bottom']],
    ['slot', 'heading', ['heading']],
  ] as const) {
    const prefix = name + '="';
    const items = await choices(filters, prefix + value, prefix);
    for (const text of choicesExpected) suggestion(filters, items, text, value);
  }
  await hover(
    filters,
    'trigger="click"',
    'trigger',
    /trigger/,
    /click/,
    /manual/
  );
  await hover(filters, '@hide=', 'hide', /@hide/, /Dismissed/);
  await hover(filters, 'badge-label=', 'badge-label', /badge-label/, /string/);
  const from = entries.length;
  for (let i = 0; i < 2; i++) {
    await checkLink(filters, '@hide=', 'hide', base, '@fires');
    await checkLink(filters, 'trigger="click"', 'trigger', base, '@property');
    await checkLink(
      filters,
      'badge-label=',
      'badge-label',
      badgeType,
      'label',
      'label'
    );
  }
  const navigation = entries
    .slice(from)
    .filter(
      (entry) => entry.kind === 'definition' && entry.outcome === 'returned'
    );
  assert.equal(navigation.length, 6, JSON.stringify(navigation));
  assert.ok(navigation[0].counts);
  assert.ok(navigation[3].counts);
  assert.equal(navigation[0].counts.mapReads, 1);
  assert.equal(navigation[0].counts.sourceReads, 1);
  assert.equal(navigation[3].counts.navigationHits, 1);
  assert.equal(navigation[3].counts.sourceReads, 0);
  assert.equal(navigation[3].counts.mapReads, 0);
  await checkLink(
    filters,
    '<x-popover >',
    'x-popover',
    'packages/popover/src/popover.ts',
    'class',
    'Popover'
  );
  await checkLink(filters, '?arrow=', 'arrow', base, '@property');
  await checkLink(
    filters,
    'placement=',
    'placement',
    base,
    '@property',
    'side'
  );
  await checkLink(filters, 'slot="heading"', 'heading', base, '@slot');
  await checkLink(results, '.side=', 'side', base, '@property');
}

const workFields = [
  'metadataChecks',
  'metadataByPath',
  'artifactChecks',
  'signatureSources',
  'memberOrderChecks',
  'sourceFiles',
  'sourceLookups',
  'resolutionChecks',
  'packageProbes',
  'modeChecks',
  'strategyFiles',
  'registrationChecks',
  'classCollections',
  'dependencyParses',
  'checkedFiles',
  'indexFiles',
  'graphEdges',
  'referenceFiles',
  'referenceResolutions',
  'physicalChecks',
];
function workOf(entry: WorkEntry) {
  assert.ok(entry.counts);
  const counts = entry.counts;
  return Object.fromEntries(workFields.map((key) => [key, counts[key]]));
}

function assertBounded(entry: WorkEntry) {
  const {counts} = entry;
  assert.ok(counts);
  assert.equal(counts.resolutionChecks, 0, JSON.stringify(entry));
  assert.equal(counts.packageProbes, 0, JSON.stringify(entry));
  assert.equal(counts.dependencyParses, 0, JSON.stringify(entry));
  assert.ok(counts.metadataChecks <= 2, JSON.stringify(entry));
  assert.ok(
    counts.strategyFiles <= 3 && counts.classCollections <= 1,
    JSON.stringify(entry)
  );
  assert.ok(counts.acquisitions > 0 && counts.acquisitions <= 5);
}

function tracked(host: TestHost, entries: WorkEntry[]) {
  return async function changed(
    doc: vscode.TextDocument,
    before: string | undefined,
    after: string | undefined,
    action = 'edit'
  ) {
    const start = entries.length;
    if (action === 'edit') {
      assert.ok(before !== undefined);
      assert.ok(after !== undefined);
      await change(doc, before, after);
    } else assert.ok(await doc.save());
    const event = await until(action + ' document event', () =>
      entries
        .slice(start)
        .find(
          (e) =>
            e.event === 'work.document' &&
            e.file === doc.fileName &&
            e.version === doc.version &&
            e.action === action
        )
    );
    const accepted = await until('accepted ' + action, () => {
      const current = entries.slice(start);
      const scheduled = current.filter(
        (e) => e.event === 'work.scheduled' && e.eventId === event.id
      );
      return current.find(
        (e) =>
          e.event === 'work.analysis' &&
          e.outcome === 'accepted' &&
          scheduled.some((s) => s.project === e.project && s.run === e.id)
      );
    });
    await host.orchestration.idle();
    assertAnalysis(accepted);
    assert.ok(accepted.events);
    assert.ok(event.id !== undefined);
    assert.ok(accepted.counts);
    assert.ok(accepted.checked);
    assert.ok(accepted.decisions);
    assert.ok(accepted.executionMs !== undefined);
    assert.ok(accepted.waitingMs !== undefined);
    assert.ok(accepted.events.includes(event.id));
    assert.ok(accepted.executionMs >= 0 && accepted.waitingMs >= 0);
    return accepted;
  };
}

function rootFile(name: string) {
  return join(vscode.workspace.workspaceFolders![0].uri.fsPath, name);
}

async function verifyDeferred(
  host: TestHost,
  filters: vscode.TextDocument,
  results: vscode.TextDocument,
  catalog: vscode.TextDocument,
  runtime: ProjectRuntime,
  entries: WorkEntry[]
) {
  const update = tracked(host, entries);
  const config = vscode.workspace.getConfiguration('ts7LitAnalyzer');
  const target = vscode.ConfigurationTarget.Workspace;
  const setTrigger = async (trigger: string) => {
    await config.update('analysis.trigger', trigger, target);
    await until(
      'analysis trigger ' + trigger,
      () => host.testing.coordinator().settings.trigger === trigger
    );
    await host.orchestration.idle();
  };
  await setTrigger('onSave');
  try {
    const yes = 'opened = true;';
    const no = 'opened = 1;';
    for (const [from, to, problems] of [
      [yes, no, ['opened', 'side']],
      [no, yes, ['side']],
    ] as const) {
      const start = entries.length;
      await change(filters, from, to);
      await until(
        'deferred API change',
        () =>
          runtime.deferred &&
          !findings(filters).length &&
          !findings(results).length
      );
      assert.ok(
        !(await choices(results, '.opened=', '.op')).some(
          (item) => completionLabel(item) === 'opened'
        )
      );
      const mark = at(results, '.opened=', 'opened');
      const links = await execute(
        'vscode.executeDefinitionProvider',
        results.uri,
        mark
      );
      assert.ok(
        !links.some((link) => link.targetUri?.fsPath === filters.fileName)
      );
      const hovers = await execute(
        'vscode.executeHoverProvider',
        results.uri,
        mark
      );
      assert.ok(
        !hovers.some((item) =>
          item.contents.some((value) =>
            (typeof value === 'string' ? value : value.value)?.includes(
              'opened:'
            )
          )
        )
      );
      await hover(catalog, '.count=', 'count', /count: number/);
      assert.deepEqual(selected(catalog), ['count']);
      assert.ok(
        !entries.slice(start).some((row) => row.event === 'work.analysis')
      );
      const save = await update(filters, undefined, undefined, 'save');
      assert.deepEqual(
        save.checked.toSorted(),
        [filters.fileName, results.fileName].sort()
      );
      assert.deepEqual(selected(results), problems);
      assert.deepEqual(selected(filters), ['trigger']);
      assert.ok(
        entries
          .slice(start)
          .filter((row) => row.event === 'work.analysis')
          .every((row) => row.project === save.project)
      );
    }
  } finally {
    await setTrigger('onType');
  }
  console.log('Verified deferred answers and independent project under onSave');
}

async function verifyFirstTemplate(
  host: TestHost,
  filters: vscode.TextDocument,
  runtime: ProjectRuntime,
  entries: WorkEntry[]
) {
  const update = tracked(host, entries);
  const current = filters.getText();
  const original = current.slice(
    current.indexOf('    return html'),
    current.indexOf('  }\n  clear()')
  );
  const empty = '    return null;\n';
  const markup = '    return html`<x-popover\n     ></x-popover>`;\n';
  const editor = await vscode.window.showTextDocument(filters, {
    preview: false,
  });
  await update(filters, original, empty);
  assert.deepEqual(runtime.published.get(filters.fileName)?.templates, []);
  const continuation = host.testing.coordinator().host.output.continuation;
  const show = continuation.show;
  const shown: number[] = [];
  continuation.show = () => {
    shown.push(filters.version);
  };
  try {
    await change(filters, empty, markup);
    const start = filters.getText().indexOf('></x-popover>');
    let offset = start;
    assert.ok(start > 0);
    for (const text of 'trig') {
      const point = filters.positionAt(offset);
      editor.selection = new vscode.Selection(point, point);
      assert.ok(await editor.edit((edit) => edit.insert(point, text)));
      const end = filters.positionAt(++offset);
      editor.selection = new vscode.Selection(end, end);
    }
    await until('automatic names in first inserted template', () =>
      shown.includes(filters.version)
    );
    const {items} = await execute(
      'vscode.executeCompletionItemProvider',
      filters.uri,
      filters.positionAt(offset)
    );
    const item = suggestion(filters, items, 'trigger', 'trig');
    assert.ok(
      await editor.edit((edit) =>
        edit.replace(
          item.range instanceof vscode.Range
            ? item.range
            : item.range.replacing,
          item.insertText
        )
      )
    );
    await host.orchestration.idle();
    assert.ok(filters.getText().includes(' trigger></x-popover>'));
    await update(filters, markup.replace(' ></x', ' trigger></x'), original);
    assert.equal(filters.getText(), current);
    assert.deepEqual(selected(filters), ['trigger']);
    console.log('Verified automatic names in a first inserted template');
  } finally {
    continuation.show = show;
  }
}

async function verifyInstalledChanges(
  host: TestHost,
  filters: vscode.TextDocument,
  results: vscode.TextDocument,
  runtime: ProjectRuntime,
  entries: WorkEntry[]
) {
  const update = tracked(host, entries);
  const dependency = 'node_modules/@demo/headless/dist/base';
  const map = rootFile(dependency + '.d.ts.map');
  const held = rootFile('../held.d.ts.map');
  await rename(map, held);
  try {
    await checkLink(filters, '@hide=', 'hide', dependency + '.d.ts', '@fires');
    await checkLink(
      filters,
      'placement=',
      'placement',
      dependency + '.d.ts',
      'side',
      'side'
    );
    await checkLink(results, '.side=', 'side', dependency + '.d.ts', 'side');
  } finally {
    await rename(held, map);
  }
  await checkLink(filters, '@hide=', 'hide', base, '@fires');
  await checkLink(
    filters,
    'placement=',
    'placement',
    base,
    '@property',
    'side'
  );
  await checkLink(results, '.side=', 'side', base, '@property');
  console.log('Verified declaration fallback and map restoration');

  async function replace(
    file: string,
    text: string,
    element: string,
    added: string,
    removed: string
  ) {
    const before = runtime.acceptedRevision;
    await writeFile(file, text);
    await until(
      'disk notification for ' + added,
      () => runtime.acceptedRevision > before
    );
    await host.orchestration.idle();
    const items = await names(filters, element);
    assert.ok(
      items.includes(added) && !items.includes(removed),
      JSON.stringify({added, removed, items: items.slice(0, 10)})
    );
    assert.deepEqual(selected(results), ['side']);
  }

  for (const [path, element, original, alias, field, target, type] of [
    [
      dependency + '.js',
      '<x-popover >',
      'placement',
      'panel-side',
      'side',
      base,
      /bottom/,
    ],
    [
      'node_modules/@demo/badges/custom-elements.json',
      '<x-badge >',
      'badge-label',
      'badge-caption',
      'label',
      badgeType,
      /string/,
    ],
  ] as const) {
    const file = rootFile(path);
    const text = await readFile(file, 'utf8');
    assert.ok(text.includes(original));
    const replacement = text.replace(original, alias);
    const oldBinding = original + '=';
    const newBinding = alias + '=';
    try {
      await replace(file, replacement, element, alias, original);
      const old = await execute(
        'vscode.executeDefinitionProvider',
        filters.uri,
        at(filters, oldBinding, original)
      );
      assert.ok(
        !old.some((link) => link.targetUri?.fsPath === rootFile(target))
      );
      await update(filters, oldBinding, newBinding);
      await hover(filters, newBinding, alias, type);
      await checkLink(filters, newBinding, alias, target, field, field);
      assert.deepEqual(selected(filters), ['trigger']);
      await update(filters, newBinding, oldBinding);
    } finally {
      await replace(file, text, element, original, alias);
    }
    await checkLink(filters, oldBinding, original, target, field, field);
    assert.deepEqual(selected(filters), ['trigger']);
    console.log('Verified installed metadata replacement', path);
  }
}

async function verifyLinkedArtifact(
  host: TestHost,
  filters: vscode.TextDocument,
  runtime: ProjectRuntime,
  entries: WorkEntry[]
) {
  const pkg = 'node_modules/@demo/headless';
  const alias = 'node_modules/@demo/linked-headless';
  await symlink(rootFile(pkg), rootFile(alias), 'junction');
  const direct = await open(pkg + '/dist/base.js');
  const doc = await open(alias + '/dist/base.js');
  const file = rootFile(pkg + '/dist/base.js');
  await until('tracked package alias', () =>
    host.testing.coordinator().tracker.get(doc.uri)
  );
  await host.orchestration.idle();
  const update = tracked(host, entries);
  const original = await readFile(file, 'utf8');
  assert.equal(doc.getText(), original);
  assert.notEqual(doc.fileName, file);
  assert.ok(runtime.serverProject);
  assert.ok(
    runtime.serverProject.inputs()?.sources &&
      !runtime.serverProject.inputs()?.sources.includes(file)
  );
  const check = async (expected: string, absent: string) => {
    const labels = await names(filters, '<x-popover >');
    assert.ok(
      labels.includes(expected) && !labels.includes(absent),
      JSON.stringify({expected, absent, labels: labels.slice(0, 12)})
    );
    assert.deepEqual(selected(filters), ['trigger']);
  };
  const close = async (document: vscode.TextDocument) => {
    const tab = vscode.window.tabGroups.all
      .flatMap((group) => group.tabs)
      .find(
        (t) =>
          t.input instanceof vscode.TabInputText &&
          t.input.uri.fsPath === document.fileName
      );
    assert.ok(tab && (await vscode.window.tabGroups.close(tab)));
    await until(
      'closed package tab',
      () => !host.testing.coordinator().tracker.get(document.uri)
    );
    await host.orchestration.idle();
  };
  await update(doc, 'placement', 'linked-side');
  assert.equal(await readFile(file, 'utf8'), original);
  const ambiguous = await names(filters, '<x-popover >');
  assert.ok(
    !ambiguous.includes('linked-side') && !ambiguous.includes('placement')
  );
  await close(direct);
  await check('linked-side', 'placement');
  await update(doc, '', '', 'save');
  await check('linked-side', 'placement');
  await update(doc, 'linked-side', 'placement');
  await check('placement', 'linked-side');
  await update(doc, '', '', 'save');
  assert.equal(await readFile(file, 'utf8'), original);
  await close(doc);
  await check('placement', 'linked-side');
  for (const [from, to] of [
    ['if (this.opened)', 'if (!!this.opened)'],
    ['if (!!this.opened)', 'if (this.opened)'],
  ]) {
    assertBounded(await update(filters, from, to));
  }
  assert.ok(runtime.serverProject);
  assert.ok(
    runtime.serverProject.inputs()?.sources &&
      !runtime.serverProject.inputs()?.sources.includes(file)
  );
  console.log('Verified unsaved and saved JavaScript through a directory link');
}

async function verifySettledSave(
  host: TestHost,
  filters: vscode.TextDocument,
  results: vscode.TextDocument,
  entries: WorkEntry[]
) {
  const update = tracked(host, entries);
  const original = '.trigger=${"invalid"}';
  const dirty = '.trigger=${"still-invalid"}';
  for (const [from, to] of [
    [original, dirty],
    [dirty, original],
  ]) {
    const changed = await update(filters, from, to);
    assertBounded(changed);
    for (let i = 0; i < 2; i++) {
      await hover(filters, to, 'trigger', /manual/, /click/);
      await checkLink(filters, to, 'trigger', base, '@property');
    }
    const saved = await update(filters, undefined, undefined, 'save');
    assertBounded(saved);
    assert.equal(saved.counts.strategyFiles, 0);
    assert.equal(saved.counts.classCollections, 0);
    assert.equal(saved.counts.checkedFiles, 0, JSON.stringify(saved));
    assert.deepEqual(saved.checked, []);
    assert.equal(saved.kept, 2);
    assert.deepEqual(selected(filters), ['trigger']);
    assert.deepEqual(selected(results), ['side']);
  }
  console.log('Verified settled saves with no rule pass');
}

async function verifyNested(
  host: TestHost,
  filters: vscode.TextDocument,
  entries: WorkEntry[]
) {
  const update = tracked(host, entries);
  const method = '    this.close();';
  const nested =
    method +
    "\n    html`<section>${html`<x-popover .trigger=${'nested'}></x-popover>`}</section>`;";
  const valid = nested.replace("'nested'", "'manual'");
  const checking = update(filters, method, nested);
  await until('nested text', () => filters.getText().includes(nested));
  const options = await choices(filters, nested, '.tr');
  suggestion(filters, options, 'trigger');
  assertBounded(await checking);
  assert.deepEqual(selected(filters), ['trigger', 'trigger']);
  await hover(filters, nested, 'trigger', /manual/, /click/);
  assertBounded(await update(filters, nested, valid));
  assert.deepEqual(selected(filters), ['trigger']);
  assertBounded(await update(filters, valid, method));
  console.log('Verified immediate nested markup queries after a method edit');
}

async function verifyEdits(
  host: TestHost,
  filters: vscode.TextDocument,
  results: vscode.TextDocument,
  entries: WorkEntry[]
) {
  const update = tracked(host, entries);
  const start = 'if (this.opened) this.opened = false;';
  const longer = 'if (this.opened) {\n      this.opened = false;\n    }';
  const locate = () =>
    checkLink(
      results,
      '.opened=',
      'opened',
      'apps/playground/search/src/filters.ts',
      'opened ='
    );
  const initial = await locate();
  const previous = findings(filters)[0].range.start.line;
  const mark = entries.length;
  const changed = await update(filters, start, longer);
  assertBounded(changed);
  assert.deepEqual(changed.checked, [filters.fileName]);
  assert.equal(changed.kept, 1);
  assert.equal(changed.counts.strategyFiles, 0);
  assert.equal(changed.counts.classCollections, 0);
  assert.equal(changed.counts.metadataChecks, 2);
  assert.equal(changed.counts.defaultProjects, 0);
  assert.equal(changed.counts.physicalChecks, 0);
  assert.equal(changed.counts.lookupRecords, 0);
  assert.equal(changed.counts.templateLookupRecords, 0);
  assert.equal(findings(filters)[0].range.start.line, previous + 2);
  assert.equal((await locate()).line, initial.line + 2);
  assert.deepEqual(selected(results), ['side']);
  const undo = await update(filters, longer, start);
  assertBounded(undo);
  assert.equal((await locate()).line, initial.line);
  const api = await update(filters, 'opened = true;', 'opened = 1;');
  assertBounded(api);
  assert.deepEqual(
    api.checked.toSorted(),
    [filters.fileName, results.fileName].sort()
  );
  assert.deepEqual(selected(results), ['opened', 'side']);
  await hover(results, '.opened=', 'opened', /opened: number/);
  assertBounded(await update(filters, 'opened = 1;', 'opened = true;'));
  assert.deepEqual(selected(results), ['side']);
  const broken = await update(filters, 'this.close();', 'this.');
  assertBounded(broken);
  assert.deepEqual(selected(filters), ['trigger']);
  assertBounded(await update(filters, '    this.\n', '    this.close();\n'));
  assert.ok(
    entries
      .slice(mark)
      .filter((entry) => entry.event === 'work.analysis')
      .every((entry) => entry.project === changed.project)
  );
  return {
    method: workOf(changed),
    api: workOf(api),
    broken: workOf(broken),
    members: changed.counts.members,
  };
}

async function verifyImportSequence(
  host: TestHost,
  filters: vscode.TextDocument,
  results: vscode.TextDocument,
  runtime: ProjectRuntime,
  entries: WorkEntry[]
) {
  const update = tracked(host, entries);
  const original = filters.getText();
  const line = findings(filters)[0].range.start.line;
  const tag = 'x-price-filter';
  async function available() {
    const items = await choices(filters, '<x-popover >', '<x-');
    return items.some((item) => item.label === tag);
  }
  assert.equal(await available(), false);
  let prefix = '';
  let shifts = 0;
  const work: Record<string, ReturnType<typeof workOf>> = {};
  for (const [kind, path, checks] of [
    ['existing', './results.js', 1],
    ['added', '../optional/price-filter.js', 2],
    ['missing', './not-present.js', 1],
  ] as const) {
    const inserted = "import '" + path + "';\n";
    const current = await update(filters, '', inserted);
    prefix = inserted + prefix;
    const added = kind === 'added';
    const {counts} = current;
    const context = JSON.stringify(current);
    assert.equal(counts.resolutionChecks, checks, context);
    // optional/price-filter.ts is the first use of Lit from its directory.
    if (added) assert.ok(counts.packageProbes > 0, context);
    else assert.equal(counts.packageProbes, 0, context);
    assert.equal(counts.metadataChecks, added ? 3 : 2, context);
    assert.equal(counts.strategyFiles, Number(added), context);
    assert.equal(counts.classCollections, 0, context);
    assert.equal(counts.referenceResolutions, 0, context);
    assert.equal(counts.dependencyParses, 0, context);
    shifts++;
    assert.equal(findings(filters)[0].range.start.line, line + shifts);
    assert.deepEqual(selected(filters), ['trigger']);
    assert.deepEqual(selected(results), ['side']);
    assert.equal(await available(), kind !== 'existing');
    assert.equal(
      runtime.serverProject
        ?.inputs()
        ?.sources.some((path) => path.endsWith('/optional/price-filter.ts')),
      kind !== 'existing'
    );
    work[kind] = workOf(current);
  }
  const removal = await update(filters, prefix, '');
  assert.equal(removal.counts.resolutionChecks, 0, JSON.stringify(removal));
  assert.equal(removal.counts.packageProbes, 0, JSON.stringify(removal));
  assert.equal(await available(), false);
  assert.equal(filters.getText(), original);
  assert.equal(findings(filters)[0].range.start.line, line);
  assert.deepEqual(selected(results), ['side']);
  return work;
}

async function verifyListener(
  host: TestHost,
  filters: vscode.TextDocument,
  entries: WorkEntry[]
) {
  await until('first Search diagnostic', () => findings(filters).length === 1);
  await host.orchestration.idle();
  const update = tracked(host, entries);
  const original = '@hide=';
  const typed = '@p @hide=';
  const insert = await update(filters, original, typed);
  suggestion(
    filters,
    await choices(filters, typed, '@p'),
    'position-updated',
    'p'
  );
  const removal = await update(filters, typed, original);
  for (const entry of [insert, removal]) {
    assertBounded(entry);
    assert.equal(entry.counts.classCollections, 0);
    assert.equal(entry.counts.memberOrderChecks, 0);
    assert.equal(entry.counts.lookupRecords, 0);
    assert.equal(entry.counts.templateLookupRecords, 0);
  }
  return workOf(insert);
}

async function verifyThumbnail(host: TestHost, entries: WorkEntry[]) {
  const doc = await open('apps/playground/buttons/src/thumbnail.ts');
  await until('direct base behind a declaration barrel', async () =>
    (await names(doc, '<x-thumbnail >')).includes('width')
  );
  await host.orchestration.idle();
  const attrs = await names(doc, '<x-thumbnail >');
  for (const name of ['height', 'loading', 'src', 'appearance']) {
    assert.ok(attrs.includes(name), name);
  }
  assert.ok(!attrs.includes('internal'));
  const properties = await names(doc, '<x-thumbnail .>');
  assert.ok(properties.includes('src'));
  assert.ok(!properties.includes('width'));
  const binding = 'width="400"';
  await hover(doc, binding, 'width', /width: number \| undefined/);
  await checkLink(
    doc,
    binding,
    'width',
    'node_modules/@demo/buttons/dist/thumbnail.d.ts',
    'readonly width?: number;'
  );

  const coordinator = host.testing.coordinator();
  const key = coordinator.associations.get(doc.uri.toString(true));
  assert.ok(key);
  const runtime = coordinator.runtimes.get(key);
  assert.ok(runtime);
  const barrel = rootFile('node_modules/@demo/buttons/dist/base/index.js');
  const base = rootFile('node_modules/@demo/buttons/dist/base/base.js');
  const updateDependency = async (
    file: string,
    text: string,
    expected: string | null = 'width'
  ) => {
    const revision = runtime.acceptedRevision;
    await writeFile(file, text);
    await until('dependency change', () => runtime.acceptedRevision > revision);
    await host.orchestration.idle();
    const offered = await names(doc, '<x-thumbnail >');
    assert.equal(offered.includes('appearance'), expected !== null);
    for (const name of ['width', 'image-width', 'release', 'labels']) {
      assert.equal(offered.includes(name), name === expected, name);
    }
  };
  const original = await readFile(barrel, 'utf8');
  try {
    await updateDependency(
      barrel,
      original.replace('./base.js', './other.js'),
      null
    );
  } finally {
    await updateDependency(barrel, original);
  }

  const source = await readFile(base, 'utf8');
  try {
    await updateDependency(
      base,
      source + '\n_Base.release = 2; _Base.labels = ["new"];'
    );
    await hover(doc, binding, 'width', /width: number \| undefined/);
    await checkLink(
      doc,
      binding,
      'width',
      'node_modules/@demo/buttons/dist/thumbnail.d.ts',
      'readonly width?: number;'
    );
  } finally {
    await updateDependency(base, source);
  }

  const component = rootFile('node_modules/@demo/buttons/dist/thumbnail.js');
  const implementation = await readFile(component, 'utf8');
  try {
    const configured = implementation.replace(
      'Thumbnail = apply(',
      'Thumbnail.properties = {width: {attribute: "image-width", type: Number}};\nThumbnail = apply('
    );
    assert.notEqual(configured, implementation);
    await updateDependency(component, configured, 'image-width');
  } finally {
    await updateDependency(component, implementation);
  }

  const edit = tracked(host, entries);
  try {
    const change = await edit(doc, binding, 'wi');
    assertBounded(change);
    assert.equal(change.counts.artifactChecks, 0);
    const list = await choices(doc, 'wi\n    loading=', 'wi');
    suggestion(doc, list, 'width', 'wi');
    assert.ok(!list.some((item) => completionLabel(item) === 'loading'));
    const suffix = '\n    loading=';
    let previous = 'wi';
    for (const prefix of [
      'w',
      '',
      'w',
      'wi',
      'wid',
      'widt',
      'width',
      'widt',
      'wid',
      'wi',
      'w',
      '',
      '.',
      '.w',
      '.width',
    ]) {
      const current = await edit(doc, previous + suffix, prefix + suffix);
      previous = prefix;
      assertBounded(current);
      assert.equal(current.counts.artifactChecks, 0, prefix);
      const offered = await choices(doc, prefix + suffix, prefix);
      if (prefix.startsWith('.')) {
        assert.ok(
          !offered.some((item) => completionLabel(item) === 'width'),
          prefix
        );
      } else {
        suggestion(doc, offered, 'width', prefix);
        assert.ok(
          !offered.some((item) => completionLabel(item) === 'loading'),
          prefix
        );
      }
    }
    const explicit = '.width=${400}';
    await edit(doc, previous + suffix, explicit + suffix);
    await hover(doc, explicit, 'width', /width: number \| undefined/);
    await checkLink(
      doc,
      explicit,
      'width',
      'node_modules/@demo/buttons/dist/thumbnail.d.ts',
      'readonly width?: number;'
    );
  } finally {
    await vscode.window.showTextDocument(doc);
    await execute('workbench.action.files.revert');
    await host.orchestration.idle();
  }
  console.log(
    'Verified readonly attributes through direct inheritance in nested HTML'
  );
}

async function verifyButton(host: TestHost, entries: WorkEntry[]) {
  const button = await open('apps/playground/buttons/src/button.ts');
  await until('button dependency', async () =>
    (await names(button, '<x-button >')).includes('appearance')
  );
  await host.orchestration.idle();
  const attrs = await names(button, '<x-button >');
  for (const name of ['disabled', 'appearance', 'rounding'])
    assert.ok(attrs.includes(name), name);
  for (const name of ['context', 'plain'])
    assert.ok(!attrs.includes(name), name);
  const items = await choices(button, 'appearance=""', 'appearance="');
  const literals = items.filter(
    (item) => item.kind === vscode.CompletionItemKind.EnumMember
  );
  assert.equal(literals.length, 14);
  suggestion(button, literals, 'outline', '');
  for (const snippet of ['.appearance=', 'appearance="outline"']) {
    await hover(
      button,
      snippet,
      'appearance',
      /Appearance \| undefined/,
      /type Appearance =/,
      /extra-subtle/,
      /outline/
    );
    await checkLink(
      button,
      snippet,
      'appearance',
      'node_modules/@demo/buttons/dist/base/base.d.ts',
      'appearance?: Appearance;'
    );
  }
  const edit = tracked(host, entries);
  const marker = 'export const element = Button;';
  const merge = (type: string) =>
    marker +
    "\ndeclare module '@demo/buttons/base' { interface Base {proof?:" +
    type +
    '} }';
  try {
    await edit(button, marker, merge('string'));
    assert.ok((await names(button, '<x-button >')).includes('appearance'));
    const local = await edit(button, 'rounding="big"', 'rounding="small"');
    assert.equal(local.counts.dependencyParses, 0);
    assert.equal(local.counts.artifactChecks, 0);
    assert.ok((await names(button, '<x-button >')).includes('appearance'));
    const changed = await edit(button, merge('string'), merge('number'));
    assert.ok(
      changed.decisions.includes('global-augmentation'),
      JSON.stringify(changed.decisions)
    );
    assert.ok(
      !(await names(button, '<x-button >')).includes('appearance'),
      'stale mixin'
    );
    await edit(button, merge('number'), merge('string'));
    assert.ok(
      (await names(button, '<x-button >')).includes('appearance'),
      'restored mixin'
    );
  } finally {
    await vscode.window.showTextDocument(button);
    await execute('workbench.action.files.revert');
    await host.orchestration.idle();
  }
  console.log(
    'Verified inherited attributes, exact aliases, literals and definitions through a mixin'
  );
  return button;
}

async function verifyProfiles(
  host: TestHost,
  entries: WorkEntry[],
  neighbour: vscode.TextDocument
) {
  const logger = host.testing.logger;
  const normal = logger.normal;
  const warnings: Readonly<Record<string, unknown>>[] = [];
  logger.normal = function (event, fields) {
    if (event === 'configuration.invalid' && fields) warnings.push(fields);
    return normal.call(this, event, fields);
  };
  const manifest = rootFile('node_modules/@demo/rules/package.json');
  const parent = rootFile('node_modules/@demo/rules/checks.json');
  const child = rootFile('apps/playground/rules/tsconfig.json');
  const text = async (path: string) => readFile(path, 'utf8');
  const exported = await text(manifest);
  const strict = await text(parent);
  const original = await text(child);
  const docs: vscode.TextDocument[] = [];
  const project = (doc: vscode.TextDocument) => {
    const coordinator = host.testing.coordinator();
    const key = coordinator.associations.get(doc.uri.toString(true));
    return key ? coordinator.runtimes.get(key) : undefined;
  };
  const neighbourResults = () =>
    findings(neighbour).map(({code, severity}) => [code, severity]);
  const before = neighbourResults();
  try {
    for (const file of ['apply-button', 'reset-button'])
      docs.push(await open('apps/playground/rules/src/' + file + '.ts'));
    await until('two accepted rule consumers', () => {
      const runtime = project(docs[0]);
      return runtime?.openFiles.size === 2 && !runtime.stale;
    });
    await host.orchestration.idle();
    const runtime = project(docs[0]);
    assert.ok(runtime);
    assert.ok(runtime.serverProject);
    const edit = tracked(host, entries);
    const expected = [
      ['no-unknown-property', vscode.DiagnosticSeverity.Warning],
      ['no-unknown-tag-name', vscode.DiagnosticSeverity.Error],
    ];
    function check(
      both: (string | vscode.DiagnosticSeverity | undefined)[][],
      label: string
    ) {
      for (const doc of docs)
        assert.deepEqual(
          findings(doc)
            .map(({code, severity}) => [code, severity])
            .sort(),
          both,
          label + ' ' + doc.fileName
        );
      assert.deepEqual(neighbourResults(), before, 'independent project');
    }
    check(expected, 'inherited strict profile');
    const capture = (config: string) => ({
      config,
      lines: docs.flatMap((doc) =>
        findings(doc).map((item) => problemLine(doc, item))
      ),
    });

    const rules = [capture(strict)];
    const write = async (
      path: string,
      value: string,
      both: (string | vscode.DiagnosticSeverity | undefined)[][],
      label: string
    ) => {
      const previous = runtime.acceptedRevision;
      await writeFile(path, value);
      try {
        await until(label, () => {
          if (runtime.error) throw new Error(runtime.error);
          return runtime.acceptedRevision > previous && !runtime.stale;
        });
      } catch (error) {
        console.log(
          'Profile update',
          label,
          previous,
          runtime.revision,
          runtime.acceptedRevision,
          runtime.error,
          warnings.length
        );
        throw error;
      }
      await host.orchestration.idle();
      check(both, label);
    };
    const [doc] = docs;
    assert.ok(runtime.serverProject);
    const templates = runtime.serverProject.templates;
    const entry = await edit(doc, '>Apply<', '>Edit<');
    assert.equal(entry.counts.configLookups, 0);
    assert.equal(runtime.serverProject.templates, templates);
    const start = entries.length;
    await hover(doc, '<button', 'button', /button/);
    const features = entries
      .slice(start)
      .filter((e) => e.event === 'work.feature');
    assert.ok(
      features.length &&
        features.every((e) => e.counts && !e.counts.configLookups)
    );
    await edit(doc, '>Edit<', '>Apply<');
    const swapped = JSON.parse(exported);
    swapped.exports = {'./first': './checks.json', './last': './quiet.json'};
    await write(
      manifest,
      JSON.stringify(swapped),
      [],
      'package exports redirect'
    );
    await write(manifest, exported, expected, 'package exports restore');
    const empty = JSON.parse(original);
    empty.compilerOptions = {plugins: []};
    await write(child, JSON.stringify(empty), [], 'plugin array replaced');
    await write(child, original, expected, 'root inheritance restored');

    const eventProfile = (value: unknown) =>
      strict.replace(
        '[2]',
        '[2], "no-unknown-event": ' + JSON.stringify(value)
      );

    for (const [value, severity] of [
      [0, undefined],
      [false, undefined],
      [1, vscode.DiagnosticSeverity.Warning],
      [true, vscode.DiagnosticSeverity.Warning],
      [2, vscode.DiagnosticSeverity.Error],
    ] as const) {
      const both =
        severity === undefined
          ? expected
          : [['no-unknown-event', severity], ...expected];

      for (const input of [value, [value]]) {
        const config = eventProfile(input);
        await write(
          parent,
          config,
          both,
          'event level ' + JSON.stringify(input)
        );

        rules.push(capture(config));
      }
    }

    assert.equal(warnings.length, 0);
    const invalidEvent = eventProfile('2');
    await write(parent, invalidEvent, [], 'invalid event level');
    assert.equal(warnings.length, 1);
    assert.deepEqual(warnings[0], {
      projectKey: runtime.association.key,
      reason: 'Invalid level for rules.no-unknown-event',
      fallback: 'default',
    });

    await hover(doc, '<button', 'button', /button/);
    await edit(doc, '>Apply<', '>Active<');
    await edit(doc, '>Active<', '>Apply<');
    assert.equal(warnings.length, 1);

    const repaired = eventProfile(2);
    const events = [
      ['no-unknown-event', vscode.DiagnosticSeverity.Error],
      ...expected,
    ];

    await write(parent, repaired, events, 'event level repaired');
    assert.deepEqual(
      capture(repaired),
      rules.find((profile) => profile.config === repaired)
    );

    assert.equal(warnings.length, 1);

    const invalid = strict.replace('[2]', '"private-invalid-value"');
    const previousWarnings = warnings.length;
    for (let i = 1; i <= 2; i++) {
      await write(parent, invalid, [], 'invalid profile');
      assert.equal(warnings.length, previousWarnings + i);
      const warning = warnings.at(-1);
      assert.ok(warning);
      assert.equal(warning.projectKey, runtime.association.key);
      assert.equal(typeof warning.reason, 'string');
      assert.match(warning.reason as string, /no-unknown-tag-name/);
      assert.doesNotMatch(JSON.stringify(warnings), /private-invalid-value/);
      await hover(doc, '<button', 'button', /button/);
      await edit(doc, '>Apply<', '>Active<');
      await edit(doc, '>Active<', '>Apply<');
      assert.equal(warnings.length, previousWarnings + i);
      await write(parent, strict, expected, 'profile repair');
    }
    console.log(
      'Verified inherited strict checks, multiple configurations, redirects, repair and profile isolation'
    );
    return {profiles: rules, invalidEvent};
  } finally {
    logger.normal = normal;
    if ((await text(parent)) !== strict) {
      await writeFile(parent, strict);
    }

    for (const doc of docs) {
      if (!doc.isDirty) continue;
      await vscode.window.showTextDocument(doc);
      await execute('workbench.action.files.revert');
    }
  }
}

async function verifyCatalog(
  host: TestHost,
  first: vscode.TextDocument,
  second: vscode.TextDocument,
  independent: ProjectRuntime,
  entries: WorkEntry[]
) {
  const documents = [first, second];
  const versions = documents.map((doc) => doc.version);
  const problems = () => savedProblems(documents);
  const initial = problems();
  assert.deepEqual(initial, expectedProblems.number);
  await hover(first, '.count=', 'count', /count: number/);
  await host.orchestration.idle();

  const coordinator = host.testing.coordinator();
  const key = coordinator.associations.get(first.uri.toString(true));
  assert.ok(key);
  const runtime = coordinator.runtimes.get(key);
  assert.ok(runtime);
  assert.notEqual(runtime, independent);
  const path = rootFile(counterFile);
  await waitForWorkspaceWatcher(dirname(path));
  await host.orchestration.idle();
  const uri = vscode.Uri.file(path);
  // The first observation can announce an existing file as newly created.
  // Establish it before measuring changes to a known contributor.
  const baseline = runtime.acceptedRevision;
  await vscode.workspace.fs.writeFile(
    uri,
    Buffer.from((await readFile(path, 'utf8')) + '\n')
  );
  const watches = coordinator.server.watches;
  assert.ok(watches);
  const notify = () => {
    watches['send'](path, false, dirname(path));
    watches['send'](path, false);
  };
  notify();
  await until(
    'established file observation',
    () => runtime.acceptedRevision > baseline && !runtime.stale
  );
  await host.orchestration.idle();
  assert.deepEqual(problems(), expectedProblems.number);
  assert.equal(coordinator.tracker.get(uri), undefined);
  const previous = runtime.acceptedRevision;
  const independentRevision = independent.revision;
  const start = entries.length;
  const recent = () => entries.slice(start);
  const position = at(first, '.count=', 'count');
  assert.ok(runtime.serverProject);
  const templates = runtime.serverProject.templates;
  const original = templates.hover;
  const gate = Promise.withResolvers<void>();
  let ready = false;
  let holdMs = 0;
  templates.hover = async function (...args) {
    const result = await original.apply(this, args);
    if (args[0] === first.fileName) {
      assert.equal(result?.typeText, 'number');
      ready = true;
      const held = performance.now();
      await gate.promise;
      holdMs = performance.now() - held;
    }
    return result;
  };

  try {
    const pending = execute('vscode.executeHoverProvider', first.uri, position);
    await until('completed hover held before delivery', () => ready);
    if (process.env.LIT_CATALOG_ATOMIC === '1') {
      replaceCounter(rootFile(''));
    } else {
      for (const text of counterReplacements(await readFile(path, 'utf8'))) {
        await vscode.workspace.fs.writeFile(uri, Buffer.from(text));
      }
      notify();
    }

    await until('observed closed counter replacement', () =>
      recent().some(
        (e) =>
          e.event === 'work.document' && e.action === 'disk' && e.file === path
      )
    );
    gate.resolve();
    const hovers = await pending;
    assert.ok(
      !hovers.some((item) =>
        item.contents.some((value) =>
          (typeof value === 'string' ? value : value.value)?.includes(
            'count: number'
          )
        )
      )
    );
  } finally {
    templates.hover = original;
    gate.resolve();
  }

  await until(
    'updated catalog diagnostics',
    () =>
      runtime.acceptedRevision > previous &&
      !runtime.stale &&
      problems().length === 1 &&
      problems()[0] === expectedProblems.string[0]
  );
  await host.orchestration.idle();

  // Replay overlapping directory and workspace notifications for the settled file.
  const current = runtime.revision;
  notify();
  await host.orchestration.idle();
  assert.equal(runtime.revision, current);
  await hover(first, '.count=', 'count', /count: string/);
  await checkLink(first, '.count=', 'count', counterFile, "count = '';");
  await host.orchestration.idle();
  assert.deepEqual(
    documents.map((doc) => doc.version),
    versions
  );
  assert.equal(
    independent.revision,
    independentRevision,
    'Search was invalidated by a Catalog change'
  );
  const updated = problems();
  assert.deepEqual(updated, expectedProblems.string);

  const analyses = recent().filter((e) => e.event === 'work.analysis');
  const accepted = analyses.filter((e) => e.outcome === 'accepted');
  assert.equal(accepted.length, 1, JSON.stringify(analyses));
  assert.ok(accepted[0].checked);
  assert.deepEqual(
    accepted[0].checked.toSorted(),
    documents.map((doc) => doc.fileName).sort()
  );
  assert.ok(analyses.every((e) => e.project === accepted[0].project));
  const pendingHover = recent().find(
    (e) =>
      e.event === 'work.feature' &&
      e.kind === 'hover' &&
      e.file === first.fileName
  );
  assert.ok(
    pendingHover &&
      pendingHover.outcome &&
      ['stale', 'cancelled'].includes(pendingHover.outcome),
    JSON.stringify(pendingHover)
  );
  assert.ok(pendingHover);
  const {waitingMs, executionMs} = pendingHover;
  assert.ok(waitingMs !== undefined && executionMs !== undefined);
  assert.ok(waitingMs >= 0 && executionMs >= 0 && holdMs > 0);
  // A synchronization retry may have no queued document event of its own.
  assert.ok(
    analyses.some(
      (e) =>
        e.action === 'disk' && e.waitingMs !== undefined && e.waitingMs >= 0
    )
  );
  assert.ok(
    analyses.every((e) => e.executionMs !== undefined && e.executionMs >= 0)
  );
  console.log(
    'Verified counter replacement',
    JSON.stringify({
      provider: {waitingMs, executionMs, holdMs},
      analyses: analyses.map(
        ({action, outcome, waitingMs, executionMs, checked}) => ({
          action,
          outcome,
          waitingMs: waitingMs ?? null,
          executionMs,
          checked: checked?.length,
        })
      ),
    })
  );
  return {initial, updated};
}

export async function run() {
  const extension = vscode.extensions.getExtension<TestHost>(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  assert.ok(extension);
  const host = await extension.activate();
  const {logger} = host.testing;
  const entries: WorkEntry[] = [];
  const original = logger.debug.bind(logger);
  logger.debug = (event, fields) => {
    if (event.startsWith('work.')) entries.push({event, ...fields});
    original(event, fields);
  };
  const catalog = await open('apps/catalog/' + consumers[0]);
  const second = await open('apps/catalog/' + consumers[1]);
  const filters = await open('apps/playground/search/src/filters.ts');
  let results: vscode.TextDocument | undefined;
  try {
    const listener = await verifyListener(host, filters, entries);
    const openedResults = await open('apps/playground/search/src/results.ts');
    results = openedResults;
    await until('two Lit consumers in each application', () =>
      [catalog, second, filters, openedResults].every(
        (doc) => findings(doc).length === 1
      )
    );
    await host.orchestration.idle();
    assert.equal(
      host.orchestration.snapshot().runtimes.filter((r) => r.resident).length,
      2
    );
    const coordinator = host.testing.coordinator();
    const key = coordinator.associations.get(filters.uri.toString(true));
    assert.ok(key);
    const runtime = coordinator.runtimes.get(key);
    assert.ok(runtime);
    const inputs = () => {
      assert.ok(runtime.serverProject);
      const inputs = runtime.serverProject.inputs();
      assert.ok(inputs);
      return inputs.sources;
    };
    assert.ok(inputs().some((file) => file.endsWith('/dist/base.d.ts')));
    assert.ok(!inputs().some((file) => file.endsWith('/src/base.ts')));
    const problems = [line(filters), line(results)];
    await verifyPackages(filters, results, entries);
    assert.ok(!inputs().some((file) => file.endsWith('/src/base.ts')));
    const edits = await verifyEdits(host, filters, results, entries);
    const imports = await verifyImportSequence(
      host,
      filters,
      results,
      runtime,
      entries
    );
    const work = {...edits, listener, imports};
    await verifyNested(host, filters, entries);
    await verifySettledSave(host, filters, results, entries);
    await verifyDeferred(host, filters, results, catalog, runtime, entries);
    await verifyInstalledChanges(host, filters, results, runtime, entries);
    await verifyLinkedArtifact(host, filters, runtime, entries);
    await verifyFirstTemplate(host, filters, runtime, entries);
    assert.deepEqual(selected(catalog), ['count']);
    assert.deepEqual(selected(second), ['count']);
    assert.deepEqual([line(filters), line(results)], problems);
    assert.doesNotMatch(
      JSON.stringify(entries),
      /this\.opened|x-popover|selectedCountForPreview|Dismissed the popover/
    );
    const catalogReport = await verifyCatalog(
      host,
      catalog,
      second,
      runtime,
      entries
    );
    await verifyActions(
      vscode.Uri.file(rootFile('apps/playground/actions/src')),
      until,
      'node_modules'
    );
    await host.orchestration.idle();
    await verifyThumbnail(host, entries);
    const neighbour = await verifyButton(host, entries);
    const rules = await verifyProfiles(host, entries, neighbour);
    console.log('Verified editor workload', JSON.stringify(work));
    assert.ok(process.env.EDITOR_PROJECT_REPORT);
    await writeFile(
      process.env.EDITOR_PROJECT_REPORT,
      JSON.stringify({problems, work, rules, catalog: catalogReport})
    );
  } catch (error) {
    console.log(
      'Recent work',
      JSON.stringify(entries.slice(-3)),
      host.orchestration.snapshot()
    );
    throw error;
  } finally {
    logger.debug = original;
    for (const doc of [filters, results, catalog, second]) {
      if (!doc?.isDirty) continue;
      await vscode.window.showTextDocument(doc);
      await execute('workbench.action.files.revert');
    }
  }
}
