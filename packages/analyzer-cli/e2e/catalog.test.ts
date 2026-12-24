import {test} from 'vitest';
import {createTestProject} from '../../../tests/project-builder.js';
import {
  checkCatalogUpdate,
  prepareCatalog,
} from '../../../tests/scenarios/catalog.js';

test('a saved counter type change updates both unchanged catalog consumers', async (t) => {
  const {root: workspace} = createTestProject(t.onTestFinished);
  await prepareCatalog(workspace);
  checkCatalogUpdate(workspace);
});
