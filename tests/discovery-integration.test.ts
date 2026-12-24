import {createDiscoveryProject} from './helpers/discovery-project.js';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {afterAll, test} from 'vitest';

import {
  AnalysisCapability,
  createDiscoverySession,
  type WebComponentRecord,
} from '../packages/cem-analyzer-ts7/dist/index.js';

const fixtureDirectory = createDiscoveryProject(afterAll);

function requireComponent(
  components: readonly WebComponentRecord[],
  name: string
): WebComponentRecord {
  const component = components.find(
    (candidate) => candidate.declaration.name === name
  );
  assert.ok(component, `Expected discovered component ${name}`);
  return component;
}

test('discovers representative project and dependency public APIs', async (t) => {
  const session = await createDiscoverySession({
    mode: 'consumer',
    configFileName: join(fixtureDirectory, 'tsconfig.json'),
  });
  t.onTestFinished(() => session.dispose());

  const result = await session.collect();
  assert.equal(result.containsOverlays, false);
  assert.deepEqual(result.overlayFiles, []);

  for (const name of [
    'FixtureVanillaElement',
    'FixtureCurrentLitElement',
    'FixtureLegacyLitElement',
    'JsOnlyElement',
    'DeclarationOnlyElement',
    'DualElement',
    'MdDialog',
  ]) {
    requireComponent(result.components, name);
  }

  const dual = requireComponent(result.components, 'DualElement');
  const dualCount = dual.declaration.members?.find(
    (member) => member.name === 'count'
  );
  assert.ok(dualCount?.kind === 'field');
  assert.equal(dualCount.type?.text, 'string');
  assert.ok(
    dual.declaration.attributes?.some(
      (attribute) =>
        attribute.name === 'count' && attribute.fieldName === 'count'
    )
  );
});

test('Material Web combines declaration semantics with JavaScript metadata', async (t) => {
  const session = await createDiscoverySession({
    mode: 'consumer',
    configFileName: join(fixtureDirectory, 'tsconfig.json'),
  });
  t.onTestFinished(() => session.dispose());

  const result = await session.collect();
  const dialog = requireComponent(result.components, 'MdDialog');
  const noFocusTrap = dialog.declaration.members?.find(
    (member) => member.name === 'noFocusTrap'
  );

  assert.ok(noFocusTrap?.kind === 'field');
  assert.equal(noFocusTrap.type?.text, 'boolean');
  assert.equal(noFocusTrap.privacy, undefined);
  assert.ok(
    dialog.declaration.attributes?.some(
      (attribute) =>
        attribute.name === 'no-focus-trap' &&
        attribute.fieldName === 'noFocusTrap'
    )
  );
  assert.equal(
    dialog.analysis.complete & AnalysisCapability.semantics,
    AnalysisCapability.semantics
  );
});

test('Material Web text field inherits lowercase default names from its compiled decorators', async (t) => {
  const fileName = join(fixtureDirectory, 'src/text-field-consumer.ts');
  const session = await createDiscoverySession({
    mode: 'standalone',
    currentDirectory: fixtureDirectory,
    rootFiles: [fileName],
    files: [
      {
        fileName,
        text: "import '@material/web/textfield/filled-text-field.js';",
      },
    ],
  });
  t.onTestFinished(() => session.dispose());

  const result = await session.collect();
  const field = requireComponent(result.components, 'MdFilledTextField');
  const read = field.memberConfigurations?.find(
    (entry) => entry.memberName === 'readOnly'
  );
  assert.match(read?.fileName ?? '', /textfield\/internal\/text-field\.js$/);
  assert.equal(read?.origin, 'compiled-decorator');
  assert.deepEqual(read?.attribute, {kind: 'default', name: 'readonly'});
  assert.deepEqual(
    read?.options.find((option) => option.name === 'type')?.value,
    {kind: 'reference', name: 'Boolean'}
  );
  const declaration = field.members.find(
    (member) => member.memberName === 'readOnly'
  )?.declaration;
  assert.match(
    declaration?.fileName ?? '',
    /textfield\/internal\/text-field\.d\.ts$/
  );
  const readonly = field.declaration.attributes?.filter(
    (attribute) => attribute.fieldName === 'readOnly'
  );
  assert.deepEqual(
    readonly?.map(({name, fieldName}) => ({name, fieldName})),
    [{name: 'readonly', fieldName: 'readOnly'}]
  );
  assert.match(readonly?.[0]?.description ?? '', /edit the text field/);
  assert.ok(
    field.declaration.attributes?.some(
      (attribute) =>
        attribute.name === 'error-text' && attribute.fieldName === 'errorText'
    )
  );
});
