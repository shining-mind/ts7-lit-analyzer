import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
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
  '../../../tests/fixtures/legacy'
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

  t.after(() => registry.dispose());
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

/** Run a registered rule in isolation. [|...|] marks the only expected diagnostic. */
export function testRule(
  id: BuiltinRuleId,
  description: string,
  input: string,
  message: string,
  extra: Record<string, string> = {}
) {
  test(id + ' ' + description, async (t) => {
    const marked = imports + input;
    const start = marked.indexOf('[|');
    const end = marked.indexOf('|]') - 2;
    assert.ok(start >= 0 && end > start, 'Expected one marked range');
    const source = marked.replace('[|', '').replace('|]', '');
    const rules = Object.fromEntries(
      builtins.map((rule) => [rule.id, rule.id === id ? 'error' : 'off'])
    );

    for (const mode of ['lazy', 'eager'] as const) {
      const {analyze} = await project(t, source, mode, extra);
      const {diagnostics} = await analyze({rules});
      assert.deepEqual(
        diagnostics.map(({source, severity, range, message}) => ({
          source,
          severity,
          range,
          message,
        })),
        [{source: id, severity: 'error', range: {start, end}, message}],
        mode
      );
    }
  });
}
