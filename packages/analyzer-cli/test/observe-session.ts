import {registerHooks} from 'node:module';
import {basename} from 'node:path';
import {
  createRegistrySession as open,
  createTemplateAnalysisSession as analyze,
  type ConsumerDiscoveryOptions,
  type LazyRegistrySession,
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
  };
  return registry;
}

export function createTemplateAnalysisSession(registry: LazyRegistrySession) {
  const session = analyze(registry);
  return {
    async analyzeFile(file: string) {
      if (process.env.CLI_TEST_FAILURE === basename(file)) {
        throw new Error(`Cannot analyze ${file}`);
      }
      const result = await session.analyzeFile(file);
      console.error(`${basename(file)}: ${result.diagnostics.length} findings`);
      return result;
    },
  };
}
