// Run from the repository root with the CLI built and both fixtures installed.
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {
  closeSync,
  copyFileSync,
  existsSync,
  globSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join, relative, resolve} from 'node:path';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '../../../packages/analyzer-core/dist/index.js';
import {compare} from './compare.mjs';

const repo = resolve(import.meta.dirname, '../../..');
const workspace = join(import.meta.dirname, '.test-projects');
const modules = join(repo, 'tests/fixtures/reference/node_modules');
const material = join(modules, '@material/web');
const legacy = join(repo, 'tests/fixtures/legacy/node_modules');
const ts = createRequire(import.meta.url)(join(legacy, 'typescript'));
const manifest = JSON.parse(read(join(material, 'custom-elements.json')));
const entries = manifest.modules.flatMap((module) =>
  (module.declarations ?? [])
    .filter((declaration) => declaration.tagName)
    .map(({tagName, name}) => ({tag: tagName, path: module.path, name}))
);
const imports = entries.map(({path}) => `import '@material/web/${path}';`);
const compilerOptions = {
  target: 'ES2022',
  module: 'NodeNext',
  moduleResolution: 'NodeNext',
  strict: true,
  experimentalDecorators: true,
  useDefineForClassFields: false,
  skipLibCheck: true,
  noEmit: true,
  types: [],
};

await main();

async function main() {
  mkdirSync(join(workspace, 'out'), {recursive: true});
  process.chdir(workspace);
  save(
    'out/revision.txt',
    execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'})
  );

  console.log('1. Restore Material Web and select production files');
  restoreLibrary();
  selectProductionFiles();

  console.log('2. Generate consumer bindings and controls');
  const declarations = [
    "import {html} from 'lit';",
    ...imports,
    ...entries.map(
      ({tag}, i) => `declare const el${i}: HTMLElementTagNameMap['${tag}'];`
    ),
  ];
  const candidates = collectProperties(declarations);
  const writable = verifyAssignments(declarations, candidates);
  generateConsumers(declarations, writable);

  console.log('3. Inspect original templates and inject invalid values');
  const production = await inspectTemplates('production');
  const consumer = await inspectTemplates('consumer');
  save(
    'out/inventory.txt',
    [production.inventory, consumer.inventory].join('\n') + '\n'
  );
  console.log(production.inventory);
  console.log(consumer.inventory);

  const mutations = mutateBindings(production.bindings);
  mutateInterpolatedTags(mutations);
  verifyMutations();

  console.log('4. Run TS7, legacy and legacy strict');
  for (const project of [
    'library',
    'production',
    'consumer',
    'mutated',
    'dynamic',
    'valid',
    'invalid',
    'focus',
    'readonly',
  ]) {
    runAnalyzers(project);
  }

  console.log('5. Check report coordinates and compare coverage');
  compare(workspace);
}

// 1. Restore the published TypeScript sources without running library code.

function restoreLibrary() {
  for (const name of [
    'lit',
    '@material/web',
    '@lit/context',
    'lit-html',
    'tslib',
  ]) {
    const target = join('node_modules', name);
    mkdirSync(dirname(target), {recursive: true});
    const direct = join(modules, name);
    const source = existsSync(direct)
      ? direct
      : join(modules, '.pnpm/node_modules', name);
    assert.ok(existsSync(source), 'Missing fixture dependency ' + name);
    const link = relative(dirname(target), source);
    const previous = lstatSync(target, {throwIfNoEntry: false});
    if (previous) {
      assert.ok(
        previous.isSymbolicLink(),
        'Expected a fixture link at ' + target
      );
      if (readlinkSync(target) === link) {
        continue;
      }

      unlinkSync(target);
    }

    symlinkSync(link, target, 'dir');
  }

  copyFileSync(join(material, 'LICENSE'), 'LICENSE-material-web');
  createProject('library');
  const sources = new Set();
  const maps = readdirSync(material, {recursive: true})
    .filter((file) => file.endsWith('.js.map'))
    .sort();

  for (const file of maps) {
    const map = JSON.parse(read(join(material, file)));
    assert.equal(map.sources.length, 1, file);
    const target = resolve(
      'library/src',
      dirname(file),
      map.sourceRoot ?? '',
      map.sources[0]
    );
    assert.ok(
      target.startsWith(resolve('library/src') + '/') && target.endsWith('.ts'),
      target
    );
    assert.ok(!sources.has(target), target);
    sources.add(target);
    save(target, map.sourcesContent[0]);
  }

  save('tags.json', entries);
  console.log(`${sources.size} sources, ${entries.length} public tags`);
}

function selectProductionFiles() {
  save(
    'library/css-imports.d.ts',
    read(join(material, 'types/css-imports.d.ts'))
  );
  save('library/tsconfig.prod.json', {
    compilerOptions,
    files: entries.map((entry) => 'src/' + entry.path.replace(/\.js$/, '.ts')),
  });

  const base = resolve('library/src');
  const files = compile('library/tsconfig.prod.json', ['--listFilesOnly'])
    .split(/\r?\n/)
    .filter((file) => file.startsWith(base + '/'));
  createProject('production');
  for (const file of files)
    save(join('production/src', relative(base, file)), read(file));

  compile('production');
  console.log(`${files.length} files reachable from the public entries`);
}

// 2. Use the manifest and declarations to generate examples. Only TypeScript
// assignments decide which property cases have a valid and invalid control.

function collectProperties(declarations) {
  const classes = new Map(
    manifest.modules.flatMap((module) =>
      (module.declarations ?? []).map((declaration) => [
        module.path + '#' + declaration.name,
        declaration,
      ])
    )
  );

  createProject('oracle');
  const file = resolve('oracle/src/check.ts');
  save(file, declarations.join('\n') + '\n');
  const program = ts.createProgram([file], {
    skipLibCheck: true,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    strict: true,
    types: [],
  });

  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const candidates = [];
  const extra = [];
  const skipped = [];

  for (const [i, {tag, path, name}] of entries.entries()) {
    const declaration =
      source.statements[1 + imports.length + i].declarationList.declarations[0];
    const type = checker.getTypeAtLocation(declaration.name);
    const properties = new Map(
      checker
        .getPropertiesOfType(type)
        .map((property) => [property.name, property])
    );
    const fields = new Map();
    let current = classes.get(path + '#' + name);

    while (current) {
      for (const field of current.members ?? []) {
        if (
          field.kind === 'field' &&
          field.privacy === 'public' &&
          !field.static &&
          !fields.has(field.name)
        ) {
          fields.set(field.name, field);
        }
      }

      current = classes.get(
        current.superclass?.module + '#' + current.superclass?.name
      );
    }

    for (const [key, property] of properties) {
      if (
        !fields.has(key) &&
        isIdentifier(key) &&
        property.declarations?.some(isMaterialProperty)
      ) {
        extra.push({tag, name: key});
        fields.set(key, {extra: true});
      }
    }

    for (const [key, field] of fields) {
      const property = properties.get(key);
      if (!property || !isIdentifier(key)) {
        skipped.push({tag, key, reason: 'unknown'});
        continue;
      }

      const valueType = checker.getTypeOfSymbolAtLocation(
        property,
        declaration
      );
      const acceptsString = checker.isTypeAssignableTo(
        checker.getStringLiteralType('bad'),
        valueType
      );
      candidates.push({
        tag,
        key,
        ref: `el${i}.${key}`,
        typeText: checker.typeToString(valueType),
        attr: field.attribute,
        extra: !!field.extra,
        bad: acceptsString ? '12345' : "'bad'",
      });
    }
  }

  save('extra.json', extra);
  return {candidates, skipped};
}

function isIdentifier(name) {
  return /^[a-zA-Z_$][a-zA-Z_0-9$]*$/.test(name);
}

function isMaterialProperty(node) {
  const flags = ts.ModifierFlags;
  return (
    node.getSourceFile().fileName.includes('/@material/web/') &&
    (ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node) ||
      ts.isPropertyDeclaration(node) ||
      ts.isPropertySignature(node)) &&
    !(
      ts.getCombinedModifierFlags(node) &
      (flags.Private | flags.Protected | flags.Static)
    )
  );
}

function verifyAssignments(declarations, {candidates, skipped}) {
  const lines = [...declarations];
  for (const property of candidates) {
    const {ref, bad} = property;
    property.at = lines.length + 1;
    lines.push(`${ref} = ${ref};`, `${ref} = ${bad};`);
  }

  save('oracle/src/check.ts', lines.join('\n') + '\n');
  const diagnostics = compile('oracle', [], true);
  save('out/tsc-oracle.txt', diagnostics);
  const errors = new Map();
  for (const [, line, code] of diagnostics.matchAll(
    /check\.ts\((\d+),\d+\): error TS(\d+)/g
  )) {
    assert.ok(
      Number(line) > declarations.length,
      'Unexpected errors in consumer imports'
    );
    errors.set(Number(line), Number(code));
  }

  const writable = candidates.filter((property) => {
    const valid = errors.get(property.at);
    const invalid = errors.get(property.at + 1);
    if (!valid && invalid === 2322) return true;
    skipped.push({...property, valid, invalid});
    return false;
  });

  assert.ok(writable.length > 0, 'No verified writable properties');
  save('skipped.json', skipped);
  save('good.json', writable);
  console.log(
    `${writable.length} writable properties from ${candidates.length} candidates`
  );
  return writable;
}

function generateConsumers(declarations, writable) {
  createProject('consumer');
  const lines = [...declarations];
  const cases = [];

  function pair(kind, tag, key, positive, negative, metadata = {}) {
    for (const [valid, expr] of [
      [true, positive],
      [false, negative],
    ]) {
      lines.push(
        'html`<' + tag + ' ' + key + '=${' + expr + '}></' + tag + '>`;'
      );
      cases.push({
        line: lines.length,
        kind,
        tag,
        key,
        valid,
        expr,
        ...metadata,
      });
    }
  }

  for (const {tag, key, ref, bad, extra, attr, typeText} of writable) {
    pair('property', tag, '.' + key, ref, bad, {extra, typeText});
    if (attr && typeText === 'boolean')
      pair('boolean', tag, '?' + attr, 'true', '12345', {property: key});
  }

  for (const {tag} of entries)
    pair('event', tag, '@click', '() => {}', '12345');

  save('consumer/src/bindings.ts', lines.join('\n') + '\n');
  save('cases.json', cases);
  save('out/tsc-consumer.txt', compile('consumer'));
  console.log(`${cases.length} consumer bindings including valid controls`);

  for (const [dir, valid] of [
    ['valid', true],
    ['invalid', false],
  ]) {
    createProject(dir);
    const bindings = cases
      .filter((example) => example.valid === valid)
      .map((example) => lines[example.line - 1]);
    save(
      dir + '/src/check.ts',
      [...declarations, ...bindings].join('\n') + '\n'
    );
  }

  // Isolate the default attribute so its exit code is observable.
  for (const [dir, names] of [
    ['readonly', ['?readonly']],
    ['focus', ['?readOnly', '.readOnly']],
  ]) {
    createProject(dir);
    const controls = [
      "import {html} from 'lit';",
      "import '@material/web/textfield/filled-text-field.js';",
      ...names.map(
        (name) =>
          'html`<md-filled-text-field ' +
          name +
          '=${12345}></md-filled-text-field>`;'
      ),
    ];

    save(dir + '/src/check.ts', controls.join('\n') + '\n');
  }
}

// 3. Use the core for known bindings and an independent syntax walk for
// interpolated tags. Mutate different copies so their locations stay comparable.

async function inspectTemplates(folder) {
  const cwd = resolve(folder);
  const registry = await createRegistrySession({
    mode: 'consumer',
    eagerness: 'lazy',
    currentDirectory: cwd,
    configFileName: resolve(cwd, 'tsconfig.json'),
  });

  try {
    const files = globSync('src/**/*.ts', {cwd})
      .map((file) => resolve(cwd, file))
      .sort();

    await registry.collectScope(files, {projectSourcesOnly: true});
    const session = createTemplateAnalysisSession(registry);
    const counts = {},
      records = [],
      issues = [],
      diagnostics = [];
    let docs = 0,
      withDocs = 0;

    for (const file of files) {
      const result = await session.analyzeFile(file);
      const text = read(file);
      if (result.documents.length) withDocs++;
      for (const document of result.documents) {
        docs++;
        for (const binding of document.bindings) {
          if (!binding.expressionIndexes.length) continue;
          const kind = binding.kind + '/' + binding.shape;
          counts[kind] = (counts[kind] ?? 0) + 1;
          const at =
            binding.nameRange?.start ?? binding.expressionRanges[0].start;
          records.push({
            nameRange: binding.nameRange,
            range: binding.expressionRanges[0],
            file: file.slice(cwd.length + 1),
            line: text.slice(0, at).split('\n').length,
            kind,
            name: binding.name,
            tag: binding.elementTagName,
            staticUncertain: document.hasStaticValueUncertainty,
            expr: binding.expressionRanges.map((x) =>
              text.slice(x.start, x.end)
            ),
            issues: result.issues
              .filter((i) => i.range?.start === at)
              .map((i) => i.code),
          });
        }
      }
      issues.push(...result.issues);
      diagnostics.push(...result.diagnostics);
    }

    const view = registry.current();
    const tags = entries.map((entry) => {
      const component = view.byTagName(entry.tag);
      return {
        tag: entry.tag,
        members: component?.members.map((m) => m.memberName),
        attrs: component?.declaration.attributes?.map((a) => [
          a.name,
          a.fieldName,
        ]),
      };
    });

    save('out/' + folder + '-bindings.json', records);
    save('out/' + folder + '-registry.json', tags);
    const inventory = JSON.stringify(
      {
        folder,
        files: files.length,
        withDocs,
        docs,
        counts,
        issues: issues.length,
        diagnostics: diagnostics.length,
        tags: tags.filter((tag) => tag.members).length,
      },
      null,
      2
    );
    return {inventory, bindings: records};
  } finally {
    await registry.dispose();
  }
}

function mutateBindings(records) {
  const bindings = records.filter((binding) =>
    /^(property|boolean-attribute|event-listener)\/expression-only$/.test(
      binding.kind
    )
  );

  createProject('mutated');
  createProject('mutation-check');
  const verification = [];
  const mutations = [];

  for (const file of globSync('src/**/*.ts', {cwd: 'production'})) {
    const original = read('production/' + file);
    const selected = bindings
      .filter((binding) => binding.file === file)
      .sort((a, b) => a.range.start - b.range.start);

    let pos = 0;
    let text = '';
    for (const binding of selected) {
      assert.ok(binding.nameRange.start >= pos);
      const {name, tag, range} = binding;
      const [kind] = binding.kind.split('/');
      const replacement = kind === 'property' ? 'new Date()' : '12345';

      // Earlier replacements can move a later binding on the same line.
      const prefix = text + original.slice(pos, binding.nameRange.start);
      const line = prefix.split('\n').length;
      const col = prefix.length - prefix.lastIndexOf('\n');
      mutations.push({
        file,
        line,
        col,
        name,
        tag,
        kind,
        expr: binding.expr[0],
        replacement,
      });
      text += original.slice(pos, range.start) + replacement;
      pos = range.end;

      if (kind === 'property') {
        verification.push(
          `(null! as HTMLElementTagNameMap['${tag}']).${name} = ${replacement};`
        );
      }
    }

    save('mutated/' + file, text + original.slice(pos));
  }

  save(
    'mutation-check/src/check.ts',
    [...imports, ...verification].join('\n') + '\n'
  );
  save('mutations.json', mutations);
  return mutations;
}

function mutateInterpolatedTags(known) {
  const extra = [];
  let matched = 0;
  createProject('dynamic');

  for (const file of globSync('src/**/*.ts', {cwd: 'production'})) {
    const original = read('production/' + file);
    const source = ts.createSourceFile(
      file,
      original,
      ts.ScriptTarget.Latest,
      true
    );
    const replacements = [];

    function visit(node) {
      if (
        ts.isTaggedTemplateExpression(node) &&
        ts.isTemplateExpression(node.template)
      ) {
        let fragment = node.template.head;
        for (const span of node.template.templateSpans) {
          const match = /\s([.?@])([\w-]+)\s*=\s*["']?$/.exec(fragment.text);
          if (match) checkBinding(node, fragment, span.expression, match);
          fragment = span.literal;
        }
      }

      ts.forEachChild(node, visit);
    }

    function checkBinding(
      node,
      fragment,
      expression,
      [suffix, modifier, name]
    ) {
      const offset = fragment.end - suffix.length;
      assert.equal(original.slice(offset, offset + name.length), name);
      const position = source.getLineAndCharacterOfPosition(offset);
      const line = position.line + 1;
      const col = position.character + 1;

      if (
        known.some(
          (binding) =>
            binding.file === file &&
            binding.line === line &&
            binding.name === name
        )
      ) {
        matched++;
        return;
      }

      const tag = node.tag.getText(source);
      assert.equal(tag, 'staticHtml');
      const kind = {
        '.': 'property',
        '?': 'boolean-attribute',
        '@': 'event-listener',
      }[modifier];
      const replacement = kind === 'property' ? 'new Date()' : '12345';
      extra.push({
        file,
        line,
        col,
        name,
        kind,
        expr: expression.getText(source),
        replacement,
        tag,
      });
      replacements.push({
        start: expression.getStart(source),
        end: expression.end,
        replacement,
      });
    }

    visit(source);
    let text = original;
    for (const {start, end, replacement} of replacements.sort(
      (a, b) => b.start - a.start
    )) {
      text = text.slice(0, start) + replacement + text.slice(end);
    }

    save('dynamic/' + file, text);
  }

  assert.equal(matched, known.length);
  save('dynamic.json', extra);
  console.log(
    `${matched} known bindings and ${extra.length} on interpolated tags`
  );
}

function verifyMutations() {
  compile('dynamic');
  save('out/tsc-mutated.txt', compile('mutated'));

  // The pinned fixture has 23 property writes. Each direct assignment must fail.
  const errors = compile('mutation-check', [], true);
  save('out/tsc-mutations.txt', errors);
  assert.equal(errors.match(/error TS/g)?.length, 23);

  // The wider library includes experimental modules with missing declarations.
  save('out/tsc-library.txt', compile('library', [], true));
}

// 4. Capture each analyzer's Markdown, stderr and exit code before comparison.

function runAnalyzers(dir) {
  const legacyCli = join(legacy, 'lit-analyzer/cli.js');
  const commands = {
    ts7: [join(repo, 'packages/analyzer-cli/dist/bin.js'), '--no-color'],
    legacy: [legacyCli, '--noColor'],
    strict: [legacyCli, '--strict', '--noColor'],
  };

  const log = [];
  for (const [mode, args] of Object.entries(commands)) {
    const base = `out/${dir}-${mode}`;
    // Legacy exits before a large piped Markdown report finishes flushing.
    const report = openSync(base + '.md', 'w');
    let result;
    try {
      result = runNode([...args, '--format', 'markdown', 'src'], dir, report);
    } finally {
      closeSync(report);
    }

    save(base + '.stderr', result.stderr);
    save(base + '.json', {
      dir,
      file: 'src',
      mode,
      exit: result.status,
      signal: result.signal,
    });
    assert.ok(
      [0, 1].includes(result.status),
      `${mode} failed on ${dir}: ${result.stderr}`
    );
    log.push(`${mode} exited ${result.status}`);
  }

  save(`out/${dir}.log`, log.join('\n') + '\n');
  console.log(`${dir} — ${log.join(', ')}`);
}

// Project files and child processes.

function createProject(name) {
  save(name + '/tsconfig.json', {compilerOptions, include: ['src/**/*.ts']});
  save(name + '/package.json', {
    name: 'material-cli-' + name,
    private: true,
    type: 'module',
  });
}

function read(file) {
  return readFileSync(file, 'utf8');
}

function save(file, content) {
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(
    file,
    typeof content === 'string'
      ? content
      : JSON.stringify(content, null, 2) + '\n'
  );
}

function runNode(args, cwd, stdout = 'pipe') {
  const result = spawnSync(process.execPath, args, {
    cwd,
    stdio: ['ignore', stdout, 'pipe'],
    encoding: 'utf8',
    timeout: 180000,
    maxBuffer: 40 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.signal) throw Error(`${args[0]} stopped by ${result.signal}`);
  return result;
}

function compile(project, args = [], allowDiagnostics = false) {
  const result = runNode(
    [
      join(repo, 'node_modules/typescript/bin/tsc'),
      '-p',
      project,
      '--pretty',
      'false',
      ...args,
    ],
    workspace
  );
  if (
    result.stderr ||
    (result.status !== 0 &&
      !(allowDiagnostics && /error TS\d+/.test(result.stdout)))
  ) {
    throw Error(`tsc failed for ${project}\n${result.stderr}${result.stdout}`);
  }

  return result.stdout;
}
