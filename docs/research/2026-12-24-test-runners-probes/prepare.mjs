import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
const sources = [
  'packages/analyzer-core/test/analyzer.test.ts',
  'packages/analyzer-core/test/registry.test.ts',
  'packages/analyzer-core/test/semantics.test.ts',
  'packages/analyzer-core/test/lit-document.test.ts',
  'packages/analyzer-core/test/source-map.test.ts',
  'packages/cem-analyzer-ts7/test/semantics.test.ts',
  'packages/cem-analyzer-ts7/test/declarations.test.ts',
  'packages/cem-analyzer-ts7/test/work.test.ts',
  'packages/analyzer-cli/test/cli.test.ts',
  'packages/analyzer-core/src/template/rules/no-unknown-property/rule.test.ts',
];
const read = (file) => readFileSync(file, 'utf8');
mkdirSync('.test-dist/experiment', {recursive: true});
for (const [name, mod] of [
  ['vitest', 'vitest'],
  ['rstest', '@rstest/core'],
]) {
  const convert = (source) =>
    source
      .replace("from 'node:test'", "from '" + mod + "'")
      .replace(
        'import test, {type TestContext}',
        'import {test, type TestContext}'
      )
      .replaceAll('t.after(', 't.onTestFinished(');
  const helper = 'packages/analyzer-core/test/rule-fixture';
  writeFileSync(helper + '.' + name + '.ts', convert(read(helper + '.ts')));
  for (const file of sources) {
    const target = file.replace('.test.ts', '.' + name + '.test.ts');
    writeFileSync(
      target,
      convert(read(file)).replace(
        '.test-dist/rule-fixture.js',
        'test/rule-fixture.' + name + '.js'
      )
    );
  }
}
writeFileSync('.test-dist/experiment/list.json', JSON.stringify(sources));
