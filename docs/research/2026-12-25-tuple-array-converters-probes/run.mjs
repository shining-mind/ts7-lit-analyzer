import {resolve} from 'node:path';
import {createRegistrySession} from '../../../packages/analyzer-core/dist/index.js';
import {contextFor} from '../../../packages/analyzer-core/dist/project-context.js';

const currentDirectory = resolve(process.argv[2]);
const registry = await createRegistrySession({
  mode: 'standalone',
  currentDirectory,
  rootFiles: [resolve(currentDirectory, 'src/panel.ts')],
  compilerOptions: {
    strict: true,
    experimentalDecorators: true,
    skipLibCheck: true,
  },
});

try {
  const view = await registry.collect();
  const id = view.byTagName('x-panel').declarationEvidence.id;
  const members = new Map();

  for (const name of ['pair', 'frozenPair', 'list', 'frozenList', 'bad']) {
    members.set(name, (await registry.memberType(id, name)).reference);
  }

  await contextFor(registry).read(registry.current(), async (access) => {
    console.log('property isArrayType isTupleType');
    for (const [name, reference] of members) {
      const type = await access.resolveType(reference);
      console.log(
        name,
        await access.checker.isArrayType(type),
        type.isTupleType()
      );
    }
  });
} finally {
  await registry.dispose();
}
