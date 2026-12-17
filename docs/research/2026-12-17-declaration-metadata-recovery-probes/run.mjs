// Run from the repository root after building analyzer-core and setting up fixtures.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {createRegistrySession} from '../../../packages/analyzer-core/dist/index.js';

const read = (file) => readFileSync(file, 'utf8');
const json = (file) => JSON.parse(read(file));
const fixtures = resolve('tests/fixtures');
const ts = createRequire(import.meta.url)(
  join(fixtures, 'legacy/node_modules/typescript')
);
const material = join(fixtures, 'webcomponents/node_modules/@material/web');

const sample = `/** @fires {Event} saved */
export class Sample extends HTMLElement {
  static properties = { label: {attribute: 'public-label', reflect: true, type: String} };
  static get observedAttributes() { return ['active']; }
  get active() { return false; }
  label = '';
  run() {
    this.dispatchEvent(new Event('saved'));
    this.dispatchEvent(new CustomEvent<number>('count', {detail: 1}));
  }
}
customElements.define('x-sample', Sample);
`;

function emit(dir, source) {
  const file = join(dir, 'sample.ts');
  writeFileSync(file, source);
  execFileSync(process.execPath, [
    resolve('node_modules/typescript/bin/tsc'),
    '--ignoreConfig',
    '--target',
    'es2022',
    '--skipLibCheck',
    '--typeRoots',
    join(dir, 'empty'),
    '--declaration',
    '--emitDeclarationOnly',
    file,
  ]);
  return read(join(dir, 'sample.d.ts'));
}

async function inspect(file, text) {
  const fileName = '/app/' + file;
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'eager',
    currentDirectory: '/app',
    rootFiles: [fileName],
    files: [{fileName, text}],
  });
  try {
    const view = await registry.collect();
    const component = view.byTagName('x-sample');
    if (!component) {
      return undefined;
    }
    const names = (items) => (items ?? []).map((item) => item.name).sort();
    return {
      attributes: names(component.declaration.attributes),
      events: names(component.declaration.events),
      dispatches: names(component.eventDispatches),
    };
  } finally {
    await registry.dispose();
  }
}

async function compareDeclarations() {
  const dir = mkdtempSync(join(tmpdir(), 'declaration-facts-'));
  try {
    const declaration = emit(dir, sample);
    const changed = sample.replace('public-label', 'renamed-label');
    assert.equal(emit(dir, changed), declaration);
    const original = await inspect('sample.ts', sample);
    assert.deepEqual(original, {
      attributes: ['active', 'public-label'],
      events: ['count', 'saved'],
      dispatches: ['count', 'saved'],
    });
    assert.deepEqual(await inspect('sample.ts', changed), {
      ...original,
      attributes: ['active', 'renamed-label'],
    });
    assert.equal(await inspect('sample.d.ts', declaration), undefined);
    const mapping =
      "\ndeclare global {interface HTMLElementTagNameMap {'x-sample': Sample;}}\n";
    const mapped = await inspect('sample.d.ts', declaration + mapping);
    assert.deepEqual(mapped, {
      attributes: [],
      events: ['saved'],
      dispatches: [],
    });
    console.log({original, mapped, sameDeclarationAfterRename: true});
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

function parse(file) {
  // The fixture parser predates CSS import attributes used in some labs modules.
  const text = read(join(material, file)).replace(
    /(\.css') with \{ type: 'css' \}/g,
    '$1'
  );
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  assert.equal(source.parseDiagnostics.length, 0, file);
  return source;
}

function decoratorCalls(source) {
  const calls = [];
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === '__decorate' &&
      node.arguments.length >= 2 &&
      ts.isArrayLiteralExpression(node.arguments[0])
    ) {
      calls.push(node.arguments);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return calls;
}

function attributeName(entry, member, totals) {
  const [options] = entry.arguments;
  if (options && !ts.isObjectLiteralExpression(options)) {
    totals.unresolved++;
    return undefined;
  }
  const config = new Map(
    (options?.properties ?? []).map((p) => [p.name?.text, p.initializer])
  );
  for (const option of ['type', 'reflect', 'converter']) {
    if (config.has(option)) {
      totals[option]++;
    }
  }
  if (config.has(undefined) || config.has('state')) {
    totals.unresolved++;
    return undefined;
  }
  const attribute = config.get('attribute');
  let expected;
  if (
    !config.has('attribute') ||
    attribute?.kind === ts.SyntaxKind.TrueKeyword
  ) {
    totals.implicit++;
    expected = member.toLowerCase();
  } else if (attribute?.kind === ts.SyntaxKind.FalseKeyword) {
    totals.disabled++;
  } else if (attribute && ts.isStringLiteralLike(attribute)) {
    totals.literalAlias++;
    expected = attribute.text;
  } else {
    totals.unresolved++;
  }
  return expected;
}

function scanPackage() {
  const pkg = json(join(material, 'package.json'));
  assert.equal(pkg.version, '2.5.0');
  const manifest = json(join(material, pkg.customElements));
  const modules = new Map(
    manifest.modules.map((m) => [m.path, m.declarations ?? []])
  );
  const allFiles = readdirSync(material, {recursive: true});
  const filesWithTypes = new Set(
    allFiles.filter((file) => file.endsWith('.d.ts'))
  );
  const files = allFiles.filter((file) => file.endsWith('.js')).sort();
  const gaps = [];
  const totals = {
    js: files.length,
    withDeclaration: 0,
    customElement: 0,
    state: 0,
    property: 0,
    literalAlias: 0,
    disabled: 0,
    implicit: 0,
    unresolved: 0,
    type: 0,
    reflect: 0,
    converter: 0,
    sameMember: 0,
    matchingManifest: 0,
  };

  for (const file of files) {
    const path = file.replaceAll('\\', '/');
    const js = parse(file);
    const declarations = modules.get(path) ?? [];
    const lit = new Map();
    const members = new Map();
    const dts = file.slice(0, -3) + '.d.ts';
    if (filesWithTypes.has(dts)) {
      totals.withDeclaration++;
      for (const node of parse(dts).statements) {
        if (ts.isClassDeclaration(node) && node.name) {
          members.set(
            node.name.text,
            new Set(node.members.map((m) => m.name?.text))
          );
        }
      }
    }
    for (const stmt of js.statements) {
      if (
        !ts.isImportDeclaration(stmt) ||
        stmt.moduleSpecifier.text !== 'lit/decorators.js'
      ) {
        continue;
      }
      for (const item of stmt.importClause?.namedBindings?.elements ?? []) {
        lit.set(item.name.text, (item.propertyName ?? item.name).text);
      }
    }

    for (const [list, target, key] of decoratorCalls(js)) {
      for (const entry of list.elements) {
        if (!ts.isCallExpression(entry) || !ts.isIdentifier(entry.expression)) {
          continue;
        }
        const kind = lit.get(entry.expression.text);
        if (kind === 'customElement' || kind === 'state') {
          totals[kind]++;
        }
        if (kind !== 'property') {
          continue;
        }
        totals.property++;
        assert.ok(
          ts.isPropertyAccessExpression(target) &&
            target.name.text === 'prototype'
        );
        assert.ok(ts.isStringLiteralLike(key));
        const owner = target.expression.getText();
        const field = members.get(owner)?.has(key.text) ?? false;
        if (field) {
          totals.sameMember++;
        }
        const expected = attributeName(entry, key.text, totals);
        const manifestMatch = declarations.some(
          (d) =>
            d.name === owner &&
            d.attributes?.some(
              (a) => a.fieldName === key.text && a.name === expected
            )
        );
        if (expected && manifestMatch) {
          totals.matchingManifest++;
        }
        if (!field || (expected && !manifestMatch)) {
          gaps.push({
            path,
            owner,
            member: key.text,
            expected,
            field,
            manifestMatch,
          });
        }
      }
    }
  }
  assert.equal(
    totals.property,
    totals.implicit + totals.literalAlias + totals.disabled + totals.unresolved
  );
  assert.equal(totals.property, 256);
  assert.equal(totals.matchingManifest, 247);
  assert.equal(totals.sameMember, 251);
  console.log(totals);
  if (process.argv.includes('--gaps')) {
    console.table(gaps);
  }
}

await compareDeclarations();
scanPackage();
