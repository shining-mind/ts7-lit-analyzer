import {installedHeritage, type InstalledHeritage} from './heritage.js';
import {readProgramSource} from '../work.js';
import {createFileSystem} from 'typescript/fs';
import {mapInBatches} from '../batches.js';
import {ScriptTarget} from 'typescript/ast';
import {ModuleKind, type API} from 'typescript/async';
import {
  mergeFragment,
  type FrameworkStrategy,
  type FrameworkStrategyContext,
  type MutableFragment,
} from '../strategies/abstract.js';

/** Each call owns one isolated snapshot. Only detached facts survive its release. */
export async function collectSupplementary(
  api: API<boolean>,
  files: ReadonlyMap<string, string>,
  strategies: readonly Pick<FrameworkStrategy, 'collect'>[],
  access: Pick<
    FrameworkStrategyContext,
    | 'readSupplement'
    | 'rejectSupplement'
    | 'verifiedBases'
    | 'canInheritSupplement'
  > & {verifyHeritage?(ancestors: InstalledHeritage): void} = {}
) {
  const results = new Map<string, MutableFragment>();
  if (!files.size) return results;
  const rootFiles = [...files.keys()];
  const snapshot = await api.createSnapshot({
    fileSystem: createFileSystem([...files]),
    createPrograms: [
      {
        rootFiles,
        compilerOptions: {
          allowJs: true,
          types: [],
          noEmit: true,
          experimentalDecorators: true,
          target: ScriptTarget.ESNext,
          module: ModuleKind.NodeNext,
          noLib: true,
        },
      },
    ],
  });
  try {
    const program = snapshot.operation.createdPrograms?.[0];
    if (!program) throw new Error('Missing supplementary program.');
    const checker = program.getProject().checker;
    const sources = await mapInBatches(rootFiles, 128, (path) =>
      readProgramSource(program, path)
    );
    const sourceFiles = sources.filter((f) => f !== undefined);
    const {verifyHeritage, ...options} = access;
    const context: FrameworkStrategyContext = {
      program,
      checker,
      sourceFiles,
      supplementary: true,
      ...options,
    };
    if (verifyHeritage) {
      context.installedHeritage = await installedHeritage(context);
      verifyHeritage(context.installedHeritage);
    }
    for (const strategy of strategies) {
      const fragments = await strategy.collect(context);
      for (const fragment of fragments) {
        const key = fragment.declaration.id;
        const current = results.get(key);
        if (current) mergeFragment(current, fragment);
        else results.set(key, fragment);
      }
    }
    return results;
  } finally {
    await snapshot.dispose();
  }
}
