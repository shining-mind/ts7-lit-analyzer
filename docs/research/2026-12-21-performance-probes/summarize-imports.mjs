import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {summarizeImports} from '../../../tests/.test-dist/summarize-imports.js';
export {summarizeImports};
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const files = process.argv.slice(2);
  assert.ok(files.length, 'Pass paths to the saved interval results');
  const inputs = await Promise.all(
    files.map(async (file) => JSON.parse(await readFile(file, 'utf8')))
  );
  console.log(summarizeImports(inputs));
}
