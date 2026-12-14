// Run after pnpm perf:setup. Add --sites to include individual template locations.
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join, resolve} from 'node:path';

const fixtures = resolve(import.meta.dirname, '../../../tests/fixtures');
const material = join(fixtures, 'webcomponents/node_modules/@material/web');
const ts = createRequire(import.meta.url)(
  join(fixtures, 'legacy/node_modules/typescript')
);
const read = (file) => readFileSync(file, 'utf8');
const manifest = JSON.parse(read(join(material, 'custom-elements.json')));
const entries = manifest.modules.flatMap((module) =>
  (module.declarations ?? [])
    .filter((declaration) => declaration.tagName)
    .map(({tagName}) => ({tag: tagName, path: module.path}))
);

const requireCore = createRequire(
  new URL('../../../packages/analyzer-core/package.json', import.meta.url)
);
const {parseFragment} = await import(requireCore.resolve('parse5'));

// Index imports, registrations and template uses in the published JavaScript.
const graph = new Map();
const registrations = new Map();
const uses = [];
const dynamic = [];
const templateFiles = [];
const literals = [];

const files = readdirSync(material, {recursive: true})
  .filter((file) => file.endsWith('.js'))
  .sort();
const version = JSON.parse(read(join(material, 'package.json'))).version;
assert.equal(version, '2.5.0');

for (const file of files) {
  const edges = new Map();
  const tags = new Map();
  graph.set(file, edges);
  // TypeScript 5.2 cannot parse CSS import attributes in the GB labs modules.
  const js = read(join(material, file)).replace(
    /(\.css') with \{ type: 'css' \}/g,
    '$1'
  );
  const source = ts.createSourceFile(
    file,
    js,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS
  );
  assert.equal(source.parseDiagnostics.length, 0, file);

  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) &&
      !ts.isExportDeclaration(statement)
    )
      continue;
    const specifier = statement.moduleSpecifier?.text;
    if (specifier?.startsWith('.') && !specifier.endsWith('.css')) {
      edges.set(
        join(dirname(file), specifier),
        ts.isExportDeclaration(statement)
          ? 'export'
          : statement.importClause
            ? 'bound'
            : 'side-effect'
      );
    }

    if (!['lit', 'lit/static-html.js'].includes(specifier)) continue;
    for (const item of statement.importClause?.namedBindings?.elements ?? []) {
      tags.set(item.name.text, (item.propertyName ?? item.name).text);
    }
  }

  function visit(node) {
    const location = () => ({
      file,
      line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
    });
    if (
      ts.isCallExpression(node) &&
      ['customElement', 'customElements.define'].includes(
        node.expression.getText()
      )
    ) {
      const tag = node.arguments[0]?.text;
      assert.ok(tag && !registrations.has(tag), tag);
      registrations.set(tag, file);
    }

    if (ts.isTaggedTemplateExpression(node)) {
      const tagFunction = tags.get(node.tag.getText());
      const template = node.template;
      if (tagFunction === 'literal' && template.text?.startsWith('md-'))
        literals.push({...location(), tag: template.text});
      if (tagFunction === 'html') {
        templateFiles.push(file);
        // Keep nested templates independent and mark interpolated tag names.
        const markup = ts.isNoSubstitutionTemplateLiteral(template)
          ? template.text
          : template.head.text +
            template.templateSpans
              .map((span, index) => 'x-hole-' + index + span.literal.text)
              .join('');
        const before = uses.length;

        function walk(element) {
          const tag = element.tagName;
          if (tag?.startsWith('x-hole-'))
            dynamic.push({
              ...location(),
              expr: template.templateSpans[
                Number(tag.slice(7))
              ].expression.getText(),
            });
          else if (tag?.includes('-')) uses.push({...location(), tag});
          for (const child of element.childNodes ?? []) walk(child);
          if (element.content) walk(element.content);
        }

        walk(parseFragment(markup));
        assert.equal(
          uses.length - before,
          [...markup.matchAll(/<md-[a-z0-9-]+/g)].length,
          file
        );
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
}

// Classify each use by the way its module reaches the registration.
const reverse = new Map(files.map((file) => [file, new Set()]));
for (const [file, edges] of graph)
  for (const dependency of edges.keys()) {
    assert.ok(graph.has(dependency), file + ' -> ' + dependency);
    reverse.get(dependency).add(file);
  }

function closure(roots) {
  const seen = new Set(roots);
  for (const file of seen)
    for (const dependency of graph.get(file).keys()) seen.add(dependency);
  return seen;
}

function classify({file, tag}) {
  const target = registrations.get(tag);
  if (!target) return 'unregistered';
  if (file === target) return 'local';
  if (graph.get(file).has(target)) return graph.get(file).get(target);
  if (closure([file]).has(target)) return 'transitive';
  if ([...reverse.get(file)].some((parent) => closure([parent]).has(target)))
    return 'importer';
  return 'other';
}

for (const site of [...uses, ...literals]) site.kind = classify(site);

// Cross-check the original TypeScript side-effect imports in the npm source maps.
const tsEdges = new Map();
for (const {file, tag, kind} of [...uses, ...literals]) {
  if (kind !== 'side-effect') continue;
  if (!tsEdges.has(file)) {
    const map = JSON.parse(read(join(material, file + '.map')));
    assert.equal(map.sourcesContent.length, 1);
    const source = ts.createSourceFile(
      map.sources[0],
      map.sourcesContent[0],
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS
    );
    assert.equal(source.parseDiagnostics.length, 0, map.sources[0]);
    tsEdges.set(
      file,
      new Set(
        source.statements
          .filter(
            (statement) =>
              ts.isImportDeclaration(statement) && !statement.importClause
          )
          .map((statement) =>
            join(dirname(file), statement.moduleSpecifier.text)
          )
      )
    );
  }
  assert.ok(tsEdges.get(file).has(registrations.get(tag)), file + ' -> ' + tag);
}

// Keep polymorphic field tags separate from statically named elements.
for (const site of dynamic) {
  if (site.expr !== 'this.fieldTag') continue;
  const importers = reverse.get(site.file);
  site.importerLiterals = literals
    .filter((literal) => importers.has(literal.file))
    .map((literal) => [literal.file, literal.tag]);
  site.forwardMatches = literals
    .filter((literal) =>
      closure([site.file]).has(registrations.get(literal.tag))
    )
    .map((literal) => literal.tag);
}

// Compare public entry points with the full package.
const unique = (values) => new Set(values).size;
function countBy(sites, key) {
  const groups = Object.groupBy(sites, key);
  return Object.fromEntries(
    Object.entries(groups).map(([name, group]) => [name, group.length])
  );
}

const production = closure(entries.map((entry) => entry.path));
for (const {tag, path} of entries) assert.equal(registrations.get(tag), path);

function stats(scope) {
  const sites = uses.filter((site) => scope.has(site.file));
  const templates = templateFiles.filter((file) => scope.has(file));
  return {
    modules: scope.size,
    templates: templates.length,
    templateFiles: unique(templates),
    staticSites: sites.length,
    files: unique(sites.map((site) => site.file)),
    tags: unique(sites.map((site) => site.tag)),
    kinds: countBy(sites, (site) => site.kind),
    byTag: countBy(sites, (site) => site.tag),
  };
}

function bundle(file) {
  const scope = closure([file]);
  const tags = entries.filter((entry) => scope.has(entry.path));
  return {
    modules: scope.size,
    publicTags: tags.length,
    direct: tags.filter((entry) => graph.get(file).has(entry.path)).length,
  };
}

// Measure graph growth when walking importers of one component.
const example = 'button/internal/button.js';
const reverseClosure = new Set([example]);
const layers = [];
let frontier = [example];
while (frontier.length) {
  const reachable = closure(reverseClosure);
  layers.push({
    depth: layers.length,
    modules: reachable.size,
    manifestTags: entries.filter((entry) => reachable.has(entry.path)).length,
    includesAll: reachable.has('all.js'),
  });

  const parents = new Set(
    frontier
      .flatMap((file) => [...reverse.get(file)])
      .filter((file) => !reverseClosure.has(file))
  );
  frontier = [...parents];
  for (const file of frontier) reverseClosure.add(file);
}

console.log(
  JSON.stringify(
    {
      version,
      manifestEntries: entries.length,
      registrations: registrations.size,
      production: stats(production),
      all: stats(new Set(files)),
      exceptions: uses.filter((site) => site.kind !== 'side-effect'),
      dynamic,
      literals,
      example: {file: example, layers},
      bundles: Object.fromEntries(
        ['button/filled-button.js', 'common.js', 'all.js'].map((file) => [
          file,
          bundle(file),
        ])
      ),
      ...(process.argv.includes('--sites') ? {uses} : {}),
    },
    null,
    2
  )
);
