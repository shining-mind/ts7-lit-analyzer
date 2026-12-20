import {unlink} from 'node:fs/promises';
import {registerHooks} from 'node:module';
import {basename} from 'node:path';
import {
  createRegistrySession as open,
  createTemplateAnalysisSession as analyze,
  type ConsumerDiscoveryOptions,
  type LazyRegistrySession,
  type TemplateAnalysisOptions,
} from '@ts7-lit-analyzer/analyzer-core';

// Preload this module in an isolated CLI process to observe the real provider.
registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier === '@ts7-lit-analyzer/analyzer-core' &&
      context.parentURL === new URL('../dist/analysis.js', import.meta.url).href
    ) {
      return {url: import.meta.url, shortCircuit: true};
    }
    return next(specifier, context);
  },
});

export async function createRegistrySession(
  options: ConsumerDiscoveryOptions & {eagerness: 'lazy'}
) {
  if (process.env.CLI_TEST_FAILURE === 'open') {
    throw new Error(
      `Cannot open TypeScript project: ${options.configFileName}`
    );
  }
  const registry = await open(options);
  console.error('opened');
  const dispose = registry.dispose.bind(registry);
  registry.dispose = async () => {
    await dispose();
    console.error('disposed');
    if (process.env.CLI_TEST_FAILURE === 'dispose')
      throw new Error('Cannot dispose');
    if (process.env.CLI_TEST_FAILURE === 'read') await unlink('views/a.ts');
  };
  return registry;
}

export function createTemplateAnalysisSession(
  registry: LazyRegistrySession,
  options?: TemplateAnalysisOptions
) {
  const session = analyze(registry, options);
  return {
    async analyzeFiles(files: readonly string[]) {
      console.error('batch', files.map((file) => basename(file)).join(','));
      const results = await session.analyzeFiles(files);
      for (const result of results) {
        const name = basename(result.fileName);
        if (process.env.CLI_TEST_FAILURE === name) {
          throw new Error(`Cannot analyze ${result.fileName}`);
        }

        console.error(`${name}: ${result.diagnostics.length} findings`);
      }

      if (process.env.CLI_TEST_FAILURE === 'issues') {
        return results.map((result, index) =>
          index
            ? result
            : {
                ...result,
                issues: [
                  {code: 'fallback', message: 'File omitted'},
                  {
                    code: 'origin',
                    message: 'Explicit source',
                    fileName: files[1],
                  },
                ],
              }
        );
      }

      return results;
    },
  };
}
