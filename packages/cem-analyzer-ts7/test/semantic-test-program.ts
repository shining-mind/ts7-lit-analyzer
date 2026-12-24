import {vi} from 'vitest';
import type {Node} from 'typescript/ast';
import type {Symbol} from 'typescript/async';
import {API, type Program} from 'typescript/async';
import {createFileSystemWithLib} from 'typescript/fs';

export interface SemanticTestProject {
  program: Program;
  snapshotId: string;
}

export async function withSemanticTestProgram(
  files: Readonly<Record<string, string>>,
  run: (project: SemanticTestProject) => Promise<void>
): Promise<void> {
  const api = new API({cwd: '/virtual'});
  try {
    const snapshot = await api.createSnapshot({
      fileSystem: createFileSystemWithLib(
        Object.entries({
          '/virtual/tsconfig.json': JSON.stringify({
            compilerOptions: {
              target: 'ESNext',
              module: 'NodeNext',
              moduleResolution: 'NodeNext',
              strict: true,
              allowJs: true,
              checkJs: false,
              skipLibCheck: true,
            },
            include: ['**/*'],
          }),
          ...files,
        })
      ),
      openProjects: ['/virtual/tsconfig.json'],
      ensurePrograms: true,
    });
    const project = snapshot.getConfiguredProject('/virtual/tsconfig.json');
    if (!project) {
      throw new Error('The semantic test project was not created');
    }
    await run({program: project.program, snapshotId: String(snapshot.id)});
  } finally {
    await api.close();
  }
}

// The checker overloads this method for single nodes and batches.
// Select the overload exercised by the collector before creating the spy.
export function spyOnSymbolLookup(checker: {
  getSymbolAtLocation(node: Node): Promise<Symbol | undefined>;
}) {
  return vi.spyOn(checker, 'getSymbolAtLocation');
}
