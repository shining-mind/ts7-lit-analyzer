import {spawnSync} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {
  fixture,
  type FixtureOptions,
} from './fixtures/declaration-metadata.mjs';
import type {
  MetadataOptions,
  TemplateAnalysisOptions,
  WebComponentRecord,
} from '../packages/analyzer-core/dist/index.js';
import type {TestContext} from 'vitest';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '../packages/analyzer-core/dist/index.js';

export const tags = ['x-direct', 'x-mixed', 'x-reexport'];
export const modes = ['lazy', 'eager'] as const;

export async function setup(
  onCleanup: TestContext['onTestFinished'],
  options: FixtureOptions = {}
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lit-built-')));
  onCleanup(() => rm(root, {recursive: true, force: true}));
  const app = await fixture(root, options);
  const pkg = join(
    root,
    options.installed ? 'node_modules/metadata-kit' : 'library'
  );
  const dist = join(pkg, 'dist');
  const file = join(app, 'view.ts');
  const source = await readFile(file, 'utf8');
  const js = join(dist, 'base.js');
  const manifest = join(pkg, 'custom-elements.json');
  const declaration = join(dist, 'base.d.ts');
  const input = async (markup: string) => {
    const text = source.slice(0, source.indexOf('html`') + 5) + markup + '`;';
    await writeFile(file, text);
    return text;
  };
  function cli(...files: string[]) {
    return spawnSync(
      process.execPath,
      [
        resolve(import.meta.dirname, '../packages/analyzer-cli/dist/bin.js'),
        '--format',
        'list',
        '--no-color',
        ...files,
      ],
      {cwd: app, encoding: 'utf8'}
    );
  }
  async function check<T>(
    mode: (typeof modes)[number],
    operation: (context: CheckContext) => T | Promise<T>,
    metadata: MetadataOptions = {},
    rules: TemplateAnalysisOptions['rules'] = {}
  ): Promise<T> {
    const registry = await createRegistrySession({
      mode: 'consumer',
      currentDirectory: app,
      configFileName: join(app, 'tsconfig.json'),
      eagerness: mode,
      metadata,
    });
    try {
      const session = createTemplateAnalysisSession(registry, {rules});
      const analyze = async () => {
        const result = await session.analyzeFile(file);
        const view = registry.current();
        if (!view) throw new Error('Expected a registry view after analysis');
        return {view, record: view.byTagName('x-direct')!, result};
      };
      return await operation({
        ...(await analyze()),
        registry,
        session,
        analyze,
      });
    } finally {
      await registry.dispose();
    }
  }
  return {app, pkg, dist, js, declaration, manifest, file, input, check, cli};
}

type Analysis = {
  view: NonNullable<
    ReturnType<Awaited<ReturnType<typeof createRegistrySession>>['current']>
  >;
  record: WebComponentRecord;
  result: Awaited<
    ReturnType<ReturnType<typeof createTemplateAnalysisSession>['analyzeFile']>
  >;
};
export type CheckContext = Analysis & {
  registry: Awaited<ReturnType<typeof createRegistrySession>>;
  session: ReturnType<typeof createTemplateAnalysisSession>;
  analyze: () => Promise<Analysis>;
};

export function names(record: WebComponentRecord | undefined) {
  return record!.declaration.attributes!.map((a) => a.name);
}
