import assert from 'node:assert/strict';
import {SymbolFlags} from 'typescript/async';
import {createRegistrySession} from '../../../packages/analyzer-core/dist/index.js';
import {contextFor} from '../../../packages/analyzer-core/dist/project-context.js';

const fileName = '/virtual/listeners.ts';
const text = `export {};
interface Function {tag: string}
type Callback = globalThis.Function;
declare const broad: globalThis.Function;
declare const alias: Callback;
declare const local: Function;
declare const object: {handleEvent: Callback};
declare const explicit: () => void;
broad; alias; local; object.handleEvent; explicit;
`;
const session = await createRegistrySession({
  mode: 'standalone',
  currentDirectory: '/virtual',
  rootFiles: [fileName],
  files: [{fileName, text}],
  compilerOptions: {strict: true},
});

try {
  const view = await session.collect();
  await contextFor(session).read(view, async (access) => {
    const {checker} = access;
    const symbol = await checker.resolveName('Function', SymbolFlags.Type);
    assert.ok(symbol);
    const global = await checker.getDeclaredTypeOfSymbol(symbol);

    console.log('expression signatures sameGlobalType');
    for (const name of [
      'broad',
      'alias',
      'local',
      'object.handleEvent',
      'explicit',
    ]) {
      const position = text.lastIndexOf(name + ';') + name.length - 1;
      const reference = await session.getTypeAtPosition(fileName, position);
      assert.ok(reference);
      const type = await access.resolveType(reference);
      console.log(
        name,
        (await type.getCallSignatures()).length,
        type.id === global.id
      );
    }
  });
} finally {
  await session.dispose();
}
