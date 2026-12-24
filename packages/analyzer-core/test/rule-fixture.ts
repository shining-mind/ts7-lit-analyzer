import assert from 'node:assert/strict';
import {test, type TestContext} from 'vitest';
import {join} from 'node:path';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
  type BuiltinRuleId,
  type TemplateAnalysisOptions,
} from '../dist/index.js';
import {builtins} from '../dist/template/rules/builtins.js';

export const currentDirectory = join(
  import.meta.dirname,
  '../../../tests/fixtures/reference/apps/playground/inputs'
);
export const fileName = join(currentDirectory, 'src/rules.ts');
export const imports =
  "import {html,LitElement,nothing,noChange} from 'lit';\n";
export const markup = (body: string) => 'html`' + body + '`;';

export async function project(
  t: TestContext,
  source: string,
  eagerness: 'lazy' | 'eager' = 'lazy',
  extra: Record<string, string> = {},
  compilerOptions: Record<string, unknown> = {}
) {
  const files = [
    {fileName, text: source},
    ...Object.entries(extra).map(([name, text]) => ({
      fileName: join(currentDirectory, 'src', name),
      text,
    })),
  ];

  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness,
    currentDirectory,
    rootFiles: files.map((file) => file.fileName),
    files,
    compilerOptions: {strict: true, skipLibCheck: true, ...compilerOptions},
  });

  t.onTestFinished(() => registry.dispose());
  const analyze = async (options: TemplateAnalysisOptions = {}) => {
    const result = await createTemplateAnalysisSession(
      registry,
      options
    ).analyzeFile(fileName);
    return {
      ...result,
      ids: result.diagnostics.map((item) => item.source),
      names: result.diagnostics.map((item) =>
        source.slice(item.range.start, item.range.end)
      ),
      codes: result.issues.map((item) => item.code),
    };
  };

  return {registry, analyze};
}

interface RuleCases {
  valid: readonly string[];
  invalid: readonly {code: string; message: string}[];
  files?: Record<string, string>;
}

/** Each example runs in a fresh project for each discovery mode. */
export function testRule(
  id: BuiltinRuleId,
  {valid, invalid, files}: RuleCases
) {
  const rules = Object.fromEntries(
    builtins.map((rule) => [rule.id, rule.id === id ? 'error' : 'off'])
  );

  for (const mode of ['lazy', 'eager'] as const) {
    for (const [index, code] of valid.entries()) {
      test(`${id} (${mode}) valid #${index + 1}`, async (t) => {
        assert.doesNotMatch(code, /\[\||\|\]/, 'Unexpected diagnostic marker');
        const {analyze} = await project(t, imports + code, mode, files);
        const {diagnostics} = await analyze({rules});
        assert.deepEqual(diagnostics, []);
      });
    }

    for (const [index, {code, message}] of invalid.entries()) {
      test(`${id} (${mode}) invalid #${index + 1}`, async (t) => {
        const {source, range} = markedSource(imports + code);
        const {analyze} = await project(t, source, mode, files);
        const {diagnostics} = await analyze({rules});
        assert.deepEqual(
          diagnostics.map(({source, severity, range, message}) => ({
            source,
            severity,
            range,
            message,
          })),
          [{source: id, severity: 'error', range, message}]
        );
      });
    }
  }
}

/** Strip a single TypeScript FourSlash-style [|...|] marker and retain its UTF-16 range. */
function markedSource(code: string) {
  const start = code.indexOf('[|');
  const end = code.indexOf('|]') - 2;
  const source = code.replace('[|', '').replace('|]', '');
  assert.ok(start >= 0 && end > start, 'Expected one marked range');
  assert.doesNotMatch(
    source,
    /\[\||\|\]/,
    'Unexpected extra diagnostic marker'
  );
  return {source, range: {start, end}};
}
