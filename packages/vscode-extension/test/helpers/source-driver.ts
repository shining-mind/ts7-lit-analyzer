import assert from 'node:assert/strict';
import {register, tsImport} from 'tsx/esm/api';

type Driver = {run(): Promise<void>};

// A static benchmark can release tsx before the first editor action. Other
// tests still need the scoped loader for imports made inside run().
async function load(path: string): Promise<Driver> {
  if (process.env.LIT_TEST_STATIC_DRIVER !== '1') {
    return tsImport(path, import.meta.url);
  }
  const loader = register({namespace: 'extension-test'});
  try {
    return await loader.import(path, import.meta.url);
  } finally {
    await loader.unregister();
  }
}

export async function run() {
  const path = process.env.LIT_TEST_DRIVER;
  assert.ok(path, 'Missing extension test driver');
  const driver = await load(path);
  await driver.run();
}
