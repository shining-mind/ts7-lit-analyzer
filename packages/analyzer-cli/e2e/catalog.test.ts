import {test} from 'vitest';
import {createTestProject} from '../../../tests/project-builder.js';
import {
  checkCatalog,
  prepareCatalog,
  replaceCounter,
} from '../../../tests/performance/scenarios/catalog.js';

test('a saved counter type change updates both unchanged catalog consumers', (t) => {
  const {root: workspace} = createTestProject(t.onTestFinished);
  prepareCatalog(workspace);
  checkCatalog(workspace, 'number');
  replaceCounter(workspace);
  checkCatalog(workspace, 'string');
});
