import {BaseSequencer, startVitest} from 'vitest/node';
import {resolve, basename} from 'node:path';

const root = resolve(import.meta.dirname, '../../../packages/vscode-extension');

// This partition applies only to the 188-case inventory. Verify the exact
// complement against a full run before interpreting any partial result.
const services = [
  'Extension activation',
  'Diagnostic logging',
  'Editor analysis coordinator',
  'Coordinator deferred races(?! > (admits the ninth project|idle returns immediately))',
  'Editor document tracking and routing(?! > routes separate configured)',
  'a virtual document with the same path',
  'only full publication advances coverage',
  'a dirty hidden contributor vetoes',
].join('|');

function selection(mode) {
  if (mode === 'node') return new RegExp('^(?!.*(?:' + services + '))');
  if (mode.startsWith('services')) return new RegExp(services);
}

class ReversePathOrder extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => b.moduleId.localeCompare(a.moduleId));
  }
}

function adaptTests(mode, pool) {
  return {
    name: 'extension-host-experiment',
    enforce: 'pre',
    transform(code, id) {
      if (!id.startsWith(root + '/src/test/') || !id.endsWith('.test.ts'))
        return;
      if (mode === 'failure' && id.endsWith('/extension.test.ts')) {
        code +=
          "\ntest('deliberate probe failure', () => { throw new Error('Deliberate host assertion'); });";
      }
      return (
        "import {suite, test, beforeEach as setup, afterEach as teardown} from 'vitest';" +
        code
      );
    },
    resolveId(id) {
      if (id !== 'vscode') return;
      if (mode === 'node') return resolve(import.meta.dirname, 'node-api.mjs');
      if (pool) return '\0host-api';
    },
    load(id) {
      if (id !== '\0host-api') return;
      return Object.keys(globalThis.__probeApi)
        .filter((key) => key !== 'default')
        .map(
          (key) => 'export const ' + key + '=globalThis.__probeApi.' + key + ';'
        )
        .join('\n');
    },
  };
}

export async function execute(mode, files, pool) {
  const ctx = await startVitest(
    files,
    {
      root,
      config: false,
      watch: false,
      cache: false,
      fsModuleCache: false,
      include: ['src/test/**/*.test.ts'],
      testNamePattern: selection(mode),
      sequence: mode.endsWith('-ordered')
        ? {sequencer: ReversePathOrder}
        : undefined,
      isolate: !pool,
      fileParallelism: false,
      maxWorkers: 1,
      testTimeout: 20000,
      hookTimeout: 20000,
      pool: pool ?? 'forks',
      disableConsoleIntercept: true,
    },
    {plugins: [adaptTests(mode, pool)]}
  );
  try {
    const modules = ctx.state.getTestModules();
    let passed = 0;
    for (const mod of modules) {
      const file = basename(mod.moduleId);
      const tests = [...mod.children.allTests()];
      const count = tests.filter(
        (test) => test.result().state === 'passed'
      ).length;
      passed += count;
      console.log('PROBE module', file, mod.state(), count, tests.length);
      for (const test of tests) {
        console.log(
          'PROBE case',
          JSON.stringify([file, test.name, test.result().state, test.fullName])
        );
      }
    }
    if (
      !passed ||
      modules.some((m) => m.state() === 'failed') ||
      ctx.state.getUnhandledErrors().length
    ) {
      throw new Error('Probe tests failed');
    }
    if (files.length === 0) {
      const expected =
        mode === 'node' ? 153 : mode.startsWith('services') ? 35 : 188;
      if (passed !== expected)
        throw new Error('Unexpected number of passing tests: ' + passed);
    }
  } finally {
    await ctx.close();
  }
}
