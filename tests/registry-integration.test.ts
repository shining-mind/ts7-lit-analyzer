import {createDiscoveryProject} from './helpers/discovery-project.js';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {lstat, readFile, realpath} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {afterAll, test} from 'vitest';

import {
  AnalysisCapability,
  capabilityStatus,
  createRegistrySession,
  findEvent,
  findProperty,
  findSlot,
  memberDeclaration,
  optionalMetadataCoverage,
  resolveAttribute,
  superclassReference,
  type MemberConfiguration,
  type RegistrySession,
  type RegistryView,
  type SemanticReference,
  type WebComponentRecord,
} from '../packages/analyzer-core/dist/index.js';

const fixtureDirectory = createDiscoveryProject(afterAll);
const configFileName = join(fixtureDirectory, 'tsconfig.json');
const consumerFile = join(fixtureDirectory, 'src/consumer.ts');

async function withSession(
  run: (session: RegistrySession, view: RegistryView) => Promise<void>
): Promise<void> {
  const session = await createRegistrySession({
    mode: 'consumer',
    configFileName,
  });
  try {
    await run(session, await session.collect());
  } finally {
    await session.dispose();
  }
}

function component(view: RegistryView, name: string) {
  const found = view
    .components()
    .find((candidate) => candidate.declaration.name === name);
  assert.ok(found, `Expected component ${name}`);
  return found;
}

function reference(
  view: RegistryView,
  name: string,
  memberName: string
): SemanticReference {
  const record = component(view, name);
  const ref = record.members.find(
    (member) => member.memberName === memberName
  )?.type;
  assert.ok(ref, `Missing reference ${name}.${memberName}`);
  return ref;
}

test('consumer session collects project and dependency components with view identity', async () => {
  await withSession(async (_session, view) => {
    assert.equal(view.containsOverlays, false);
    assert.deepEqual(view.overlayFiles, []);
    assert.equal(view.project.configFileName, configFileName);
    for (const name of [
      'FixtureVanillaMetadataElement',
      'FixtureLitMetadataElement',
      'FixtureCurrentLitElement',
      'MdDialog',
      'MdFilledButton',
      'JsOnlyElement',
    ]) {
      component(view, name);
    }
    assert.equal(view.byTagName('md-dialog')?.declaration.name, 'MdDialog');
    assert.equal(view.byTagName('x-not-registered'), undefined);
  });
});

test('vanilla and Lit fixtures share one framework-neutral contract', async () => {
  await withSession(async (_session, view) => {
    const vanilla = component(view, 'FixtureVanillaMetadataElement');
    const lit = component(view, 'FixtureLitMetadataElement');
    const revived = JSON.parse(JSON.stringify(vanilla));
    assert.equal(revived.declaration.name, 'FixtureVanillaMetadataElement');
    assert.equal(findEvent(vanilla, 'vanilla-change')?.name, 'vanilla-change');
    assert.equal(findSlot(vanilla, 'header')?.name, 'header');
    assert.equal(
      findEvent(lit, 'lit-select')?.type?.text,
      'CustomEvent<string>'
    );
    assert.deepEqual(superclassReference(vanilla), {name: 'HTMLElement'});
    assert.equal(superclassReference(lit)?.name, 'LitElement');
    assert.ok(superclassReference(lit)?.package);
  });
});

test('Material Web resolves properties, attributes, inherited events, and provenance', async () => {
  await withSession(async (_session, view) => {
    const dialog = component(view, 'MdDialog');
    assert.equal(findProperty(dialog, 'noFocusTrap')?.type?.text, 'boolean');
    const alias = resolveAttribute(dialog, 'no-focus-trap');
    assert.equal(alias?.property?.name, 'noFocusTrap');

    const eventNames = (dialog.declaration.events ?? []).map(
      (event) => event.name
    );
    for (const name of ['open', 'opened', 'close', 'closed', 'cancel']) {
      assert.ok(eventNames.includes(name), `Missing inherited event ${name}`);
    }
    assert.match(
      memberDeclaration(dialog, 'open')?.fileName ?? '',
      /dialog\/internal\/dialog\.d\.ts$/
    );

    const superclass = superclassReference(dialog);
    assert.equal(superclass?.name, 'Dialog');
    assert.equal(superclass?.package, '@material/web');
    assert.match(superclass?.module ?? '', /dialog\/internal\/dialog\.d\.ts$/);

    assert.equal(
      optionalMetadataCoverage(dialog, AnalysisCapability.slots),
      'undocumented'
    );
    assert.equal(
      capabilityStatus(dialog, AnalysisCapability.semantics),
      'complete'
    );
  });
});

test('re-exported dependency keeps canonical identity through pnpm symlinks', async () => {
  const scope = join(fixtureDirectory, 'node_modules/@fixture');
  const barrel = join(scope, 'reexport');
  assert.ok((await lstat(barrel)).isSymbolicLink());
  const direct = join(scope, 'js-only');
  const nested = join(dirname(await realpath(barrel)), 'js-only');
  assert.notEqual(direct, nested);
  assert.ok((await lstat(direct)).isSymbolicLink());
  assert.ok((await lstat(nested)).isSymbolicLink());
  const target = await realpath(direct);
  assert.equal(await realpath(nested), target);

  const consumer = createRequire(consumerFile);
  const reexport = createRequire(consumer.resolve('@fixture/reexport'));
  for (const [importer, link] of [
    [consumer, direct],
    [reexport, nested],
  ] as const) {
    const candidates = importer.resolve.paths('@fixture/js-only');
    assert.ok(candidates);
    assert.equal(
      candidates.map((dir) => join(dir, '@fixture/js-only')).find(existsSync),
      link
    );
    assert.equal(
      importer.resolve('@fixture/js-only'),
      join(target, 'index.js')
    );
  }

  await withSession(async (_session, view) => {
    const record = view.byTagName('fixture-js-only');
    assert.ok(record);
    assert.equal(record.declaration.name, 'JsOnlyElement');
    const records = view
      .components()
      .filter((item) => item.declaration.name === 'JsOnlyElement');
    assert.equal(records.length, 1);
    assert.equal(records[0], record);
    assert.equal(record.declarationEvidence.package?.realPath, target);
    assert.equal(
      record.declarationEvidence.fileName,
      join(target, 'element.js')
    );
    assert.match(
      record.declarationEvidence.fileName,
      /@fixture\/js-only\/element\.js$/
    );
    assert.equal(record.declarationEvidence.package?.name, '@fixture/js-only');
    assert.match(
      record.declarationEvidence.package?.realPath ?? '',
      /node_modules\/@fixture\/js-only$/
    );
    assert.equal(view.byDeclarationId(record.declarationEvidence.id), record);
    assert.ok(
      record.consumerProvenance?.some(
        (provenance) =>
          provenance.exportName === 'PublicJsOnlyElement' &&
          provenance.package?.name === '@fixture/reexport' &&
          /@fixture\/reexport\/index\.js$/.test(provenance.module)
      ),
      'Expected the renamed consumer-facing alias and re-export module provenance'
    );
  });
});

test('same-snapshot assignability distinguishes string and number properties', async () => {
  await withSession(async (session, view) => {
    const stringCount = reference(view, 'DualElement', 'count');
    const numberCount = reference(view, 'FixtureCurrentLitElement', 'count');
    assert.equal(stringCount.snapshotId, numberCount.snapshotId);
    assert.equal(await session.isAssignable(stringCount, numberCount), false);
    assert.equal(await session.isAssignable(numberCount, numberCount), true);
    assert.equal(
      await session.isAssignableToMember(
        stringCount,
        component(view, 'FixtureCurrentLitElement'),
        'count'
      ),
      false
    );
  });
});

test('unsaved dependency overlay updates the successor view and retains the old', async () => {
  const session = await createRegistrySession({
    mode: 'consumer',
    configFileName,
  });
  try {
    const first = await session.collect();
    const record = component(first, 'JsOnlyElement');
    const fileName = record.declarationEvidence.fileName;
    const original = await readFile(fileName, 'utf8');
    const edited = original.replace('count = 0', "count = 'x'");
    assert.notEqual(edited, original);

    const second = await session.update([{fileName, text: edited}]);
    assert.ok(second.generation > first.generation);
    assert.equal(second.containsOverlays, true);
    assert.deepEqual(second.overlayFiles, [fileName]);
    assert.equal(
      findProperty(component(second, 'JsOnlyElement'), 'count')?.type?.text,
      'string'
    );
    assert.equal(
      findProperty(component(first, 'JsOnlyElement'), 'count')?.type?.text,
      'number'
    );
    assert.equal(
      component(second, 'JsOnlyElement').declarationEvidence.id,
      record.declarationEvidence.id
    );
  } finally {
    await session.dispose();
  }
});

test('lazy session reports not-collected until enrichment', async () => {
  const session = await createRegistrySession({
    mode: 'consumer',
    configFileName,
    eagerness: 'lazy',
  });
  try {
    const scoped = await session.collectScope([consumerFile]);
    const indexed = scoped.byTagName('md-dialog');
    assert.ok(indexed);
    assert.equal(
      capabilityStatus(indexed, AnalysisCapability.semantics),
      'not-collected'
    );
    const enriched = await session.enrich([indexed.declarationEvidence.id]);
    const dialog = enriched.byTagName('md-dialog');
    assert.ok(dialog);
    assert.equal(
      capabilityStatus(dialog, AnalysisCapability.semantics),
      'complete'
    );
    const query = await session.memberType(
      dialog.declarationEvidence.id,
      'noFocusTrap'
    );
    assert.equal(query?.text, 'boolean');

    const jsIndexed = scoped.byTagName('fixture-js-only');
    assert.ok(jsIndexed);
    const jsEnriched = await session.enrich([jsIndexed.declarationEvidence.id]);
    const jsOnly = jsEnriched.byTagName('fixture-js-only');
    assert.ok(jsOnly);
    for (const item of [indexed, dialog, jsOnly]) {
      const {fileName, identifierRange} = item.declarationEvidence;
      assert.ok(identifierRange);
      const text = await readFile(fileName, 'utf8');
      assert.equal(
        text.slice(identifierRange.start, identifierRange.end),
        item.declaration.name
      );
    }
    assert.ok(
      jsOnly.consumerProvenance?.some(
        (provenance) =>
          provenance.exportName === 'PublicJsOnlyElement' &&
          provenance.package?.name === '@fixture/reexport'
      ),
      'Expected lazy enrichment to retain the renamed re-export provenance'
    );
  } finally {
    await session.dispose();
  }
});

test('disposed registry session rejects further operations', async () => {
  const session = await createRegistrySession({
    mode: 'consumer',
    configFileName,
  });
  await session.collect();
  await session.dispose();
  await assert.rejects(session.collect(), /disposed/i);
});

const baseFile = '/virtual/base.ts';
const childFile = '/virtual/child.ts';
const dualFile = '/virtual/node_modules/dual/index.js';
const sourceBase = `
  export class Base extends HTMLElement {
    static properties = {readOnly: {attribute: 'base-read-only', type:Boolean}, labelText: {attribute:'label-text'}};
    readOnly = false;
    labelText = '';
  }
`;
const sourceChild = `
  import {Base} from './base.js';
  import {property} from 'lit/decorators.js';
  declare const options: {attribute: string};
  export class Child extends Base {}
  customElements.define('x-child',Child);
`;
const dualJS = `
  export class Dual extends HTMLElement {
    static properties = {readOnly: {attribute:'is-read-only', converter: codecs.flag}, jsOnly: {}};
  }
  customElements.define('x-dual',Dual);
`;

const registryFiles = {
  [baseFile]: sourceBase,
  [childFile]: sourceChild,
  '/virtual/consumer.ts': "import 'dual'; import 'declarations';",
  '/virtual/unrelated.ts': `
    export class Unrelated extends HTMLElement {
      static properties = {readOnly:{}, nameText:{attribute:'readonly-name'}};
      readOnly = true;
      nameText = '';
    }
    customElements.define('x-unrelated',Unrelated);
  `,
  '/virtual/node_modules/lit/package.json': JSON.stringify({
    name: 'lit',
    exports: {'./decorators.js': './decorators.d.ts'},
  }),
  '/virtual/node_modules/lit/decorators.d.ts':
    'export declare function property(options: unknown): any;',
  '/virtual/node_modules/dual/package.json': JSON.stringify({
    name: 'dual',
    exports: {'.': {types: './index.d.ts', default: './index.js'}},
  }),
  '/virtual/node_modules/dual/index.d.ts': `
    export declare class Dual extends HTMLElement {readOnly: boolean;}
    declare global {interface HTMLElementTagNameMap {'x-dual': Dual}}
  `,
  [dualFile]: dualJS,
  '/virtual/node_modules/declarations/package.json': JSON.stringify({
    name: 'declarations',
    types: 'index.d.ts',
  }),
  '/virtual/node_modules/declarations/index.d.ts': `
    export declare class External extends HTMLElement {readOnly:boolean;}
    declare global {interface HTMLElementTagNameMap {'x-external': External}}
  `,
};

function configuration(record: WebComponentRecord): MemberConfiguration {
  const found = record.memberConfigurations?.find(
    (entry) => entry.memberName === 'readOnly'
  );
  assert.ok(found);
  return found;
}

for (const eagerness of ['eager', 'lazy'] as const) {
  test(`${eagerness} drops a base spread issue only after every affected field is resolved`, async (t) => {
    const fileName = '/virtual/child.ts';
    const implementation = '/virtual/node_modules/dual/base.js';
    const files = {
      '/virtual/node_modules/dual/package.json': JSON.stringify({
        name: 'dual',
        exports: {'.': {types: './base.d.ts', default: './base.js'}},
      }),
      '/virtual/node_modules/dual/base.d.ts': `
        export declare class Base extends HTMLElement {readOnly: boolean;}
        export declare class Wider extends Base {labelText: string;}
      `,
      [implementation]: `
        export class Base extends HTMLElement {
          static properties = {...extra};
        }
        export class Wider extends Base {
          static properties = {...extra};
        }
      `,
      [fileName]: `
        import {Base, Wider} from 'dual';
        export class Child extends Base {
          static properties = {readOnly: {attribute: 'child-read-only'}};
        }
        export class PartialChild extends Wider {
          static properties = {readOnly: {attribute: 'child-read-only'}};
        }
        export class ResolvedChild extends PartialChild {
          static properties = {labelText: {attribute: false}};
        }
        export class DynamicChild extends Base {
          static properties = {readOnly: options};
        }
        export class Local extends HTMLElement {
          readOnly = false;
          static properties = {...extra, readOnly: {attribute: 'child-read-only'}};
        }
        customElements.define('x-child', Child);
        customElements.define('x-partial', PartialChild);
        customElements.define('x-resolved', ResolvedChild);
        customElements.define('x-dynamic', DynamicChild);
        customElements.define('x-local', Local);
      `,
    };

    const options = {
      mode: 'standalone' as const,
      currentDirectory: '/virtual',
      rootFiles: [fileName],
      files: Object.entries(files).map(([fileName, text]) => ({
        fileName,
        text,
      })),
    };
    const lazy =
      eagerness === 'lazy'
        ? await createRegistrySession({...options, eagerness})
        : undefined;
    const session = lazy ?? (await createRegistrySession(options));
    t.onTestFinished(() => session.dispose());
    const initial = lazy
      ? await lazy.collectScope([fileName])
      : await session.collect();
    const view = lazy
      ? await lazy.enrich(
          initial.components().map((record) => record.declarationEvidence.id)
        )
      : initial;

    const partial = component(view, 'PartialChild');
    assert.ok(findProperty(partial, 'labelText'));
    assert.equal(
      capabilityStatus(partial, AnalysisCapability.attributes),
      'incomplete'
    );
    assert.equal(partial.analysis.issues.length, 1);
    const [issue] = partial.analysis.issues;
    assert.equal(issue.code, 'unsupported-syntax');
    assert.equal(issue.fileName, implementation);
    assert.equal(
      issue.range?.start,
      files[implementation].lastIndexOf('...extra')
    );

    const dynamic = component(view, 'DynamicChild');
    assert.equal(dynamic.analysis.issues.length, 1);
    const [replacement] = dynamic.analysis.issues;
    assert.equal(replacement.fileName, fileName);
    assert.equal(replacement.range?.start, files[fileName].indexOf('options'));
    assert.equal(
      capabilityStatus(dynamic, AnalysisCapability.attributes),
      'incomplete'
    );

    for (const name of ['Child', 'PartialChild', 'ResolvedChild', 'Local']) {
      const record = component(view, name);
      assert.deepEqual(record.declaration.attributes, [
        {name: 'child-read-only', fieldName: 'readOnly'},
      ]);
      if (record !== partial) {
        assert.deepEqual(record.analysis.issues, []);
        assert.equal(
          capabilityStatus(record, AnalysisCapability.attributes),
          'complete'
        );
      }
    }
  });

  test.skip(`FIXME #99: ${eagerness} resolves constant decorator overrides and disabled attributes`, async (t) => {
    const text = `
      import {Base} from './base.js';
      import {property} from 'lit/decorators.js';
      const options = {attribute: 'aka'};
      const disabled = {attribute: false} as const;
      export class Child extends Base {
        @property(options) override readOnly = true;
        @property(disabled) override labelText = '';
      }
      customElements.define('x-child', Child);
    `;
    const options = {
      mode: 'standalone' as const,
      currentDirectory: '/virtual',
      rootFiles: [childFile],
      files: Object.entries({...registryFiles, [childFile]: text}).map(
        ([fileName, text]) => ({fileName, text})
      ),
      compilerOptions: {experimentalDecorators: true},
    };
    const lazy =
      eagerness === 'lazy'
        ? await createRegistrySession({...options, eagerness})
        : undefined;
    const session = lazy ?? (await createRegistrySession(options));
    t.onTestFinished(() => session.dispose());
    const initial = lazy
      ? await lazy.collectScope([childFile])
      : await session.collect();
    const view = lazy
      ? await lazy.enrich([component(initial, 'Child').declarationEvidence.id])
      : initial;
    const child = component(view, 'Child');
    assert.equal(resolveAttribute(child, 'aka')?.property?.name, 'readOnly');
    for (const name of [
      'base-read-only',
      'readonly',
      'label-text',
      'labeltext',
    ]) {
      assert.equal(resolveAttribute(child, name), undefined);
    }
    assert.ok(findProperty(child, 'labelText'));
    assert.equal(
      capabilityStatus(child, AnalysisCapability.attributes),
      'complete'
    );
  });

  test(`${eagerness} registry preserves effective mappings across source and supplemental JS edits`, async (t) => {
    const options = {
      mode: 'standalone' as const,
      currentDirectory: '/virtual',
      rootFiles: [childFile, '/virtual/consumer.ts', '/virtual/unrelated.ts'],
      files: Object.entries(registryFiles).map(([fileName, text]) => ({
        fileName,
        text,
      })),
      compilerOptions: {experimentalDecorators: true},
      collectTiming: true,
    };
    const lazy =
      eagerness === 'lazy'
        ? await createRegistrySession({...options, eagerness})
        : undefined;
    const session = lazy ?? (await createRegistrySession(options));
    t.onTestFinished(() => session.dispose());

    async function enriched(view: RegistryView) {
      return lazy
        ? lazy.enrich(
            view.components().map((record) => record.declarationEvidence.id)
          )
        : view;
    }

    const initial = lazy
      ? await lazy.collectScope(['/virtual/consumer.ts'])
      : await session.collect();
    if (lazy) {
      const indexed = component(initial, 'Dual');
      assert.equal(indexed.memberConfigurations, undefined);
      assert.equal(
        capabilityStatus(indexed, AnalysisCapability.attributes),
        'not-collected'
      );
    }

    const first = await enriched(initial);
    const child = component(first, 'Child');
    const unrelated = component(first, 'Unrelated');
    const external = component(first, 'External');
    const dual = component(first, 'Dual');
    await session.resetTimingInfo();
    assert.ok(findProperty(external, 'readOnly'));
    assert.equal(resolveAttribute(external, 'readOnly'), undefined);
    assert.equal(resolveAttribute(external, 'readonly'), undefined);
    assert.equal(external.memberConfigurations, undefined);
    assert.equal(
      resolveAttribute(unrelated, 'readonly')?.property?.name,
      'readOnly'
    );
    assert.equal(resolveAttribute(unrelated, 'readOnly'), undefined);
    assert.equal(
      resolveAttribute(dual, 'is-read-only')?.property?.name,
      'readOnly'
    );
    assert.equal(resolveAttribute(dual, 'readonly'), undefined);
    assert.equal(findProperty(dual, 'jsOnly'), undefined);
    assert.equal(resolveAttribute(dual, 'jsonly'), undefined);
    assert.equal(configuration(dual).fileName, dualFile);
    assert.deepEqual(configuration(dual).options.at(-1)?.value, {
      kind: 'reference',
      name: 'codecs.flag',
    });
    assert.deepEqual(
      JSON.parse(JSON.stringify(dual.memberConfigurations)),
      dual.memberConfigurations
    );
    assert.equal(
      resolveAttribute(child, 'base-read-only')?.property?.name,
      'readOnly'
    );
    assert.equal(configuration(child).fileName, baseFile);
    assert.equal((await session.getTimingInfo()).totals.requestCount, 0);

    const edited = await enriched(
      await session.update([
        {
          fileName: baseFile,
          text: sourceBase.replace('base-read-only', 'new-base'),
        },
        {
          fileName: dualFile,
          text: dualJS
            .replace('is-read-only', 'new-dual')
            .replace('codecs.flag', '() => secret()'),
        },
      ])
    );
    const updatedDual = component(edited, 'Dual');
    assert.equal(resolveAttribute(updatedDual, 'is-read-only'), undefined);
    assert.equal(
      resolveAttribute(updatedDual, 'new-dual')?.property?.name,
      'readOnly'
    );
    assert.equal(
      configuration(updatedDual).options.at(-1)?.value.kind,
      'function'
    );
    assert.doesNotMatch(JSON.stringify(updatedDual), /secret/);
    assert.equal(
      (await session.memberType(updatedDual.declarationEvidence.id, 'readOnly'))
        ?.text,
      'boolean'
    );
    assert.equal(
      resolveAttribute(component(edited, 'Child'), 'new-base')?.property?.name,
      'readOnly'
    );
    assert.equal(component(edited, 'Unrelated'), unrelated);
    assert.equal(
      resolveAttribute(dual, 'is-read-only')?.property?.name,
      'readOnly'
    );
    assert.equal(
      resolveAttribute(child, 'base-read-only')?.property?.name,
      'readOnly'
    );

    const restored = await enriched(
      await session.removeOverlays([baseFile, dualFile])
    );
    assert.deepEqual(
      configuration(component(restored, 'Dual')),
      configuration(dual)
    );
    assert.deepEqual(
      configuration(component(restored, 'Child')),
      configuration(child)
    );
    const override = sourceChild.replace(
      'extends Base {}',
      'extends Base { @property(options) override readOnly = true; }'
    );
    const uncertain = component(
      await enriched(
        await session.update([{fileName: childFile, text: override}])
      ),
      'Child'
    );
    for (const name of ['base-read-only', 'readonly', 'aka']) {
      assert.equal(resolveAttribute(uncertain, name), undefined);
    }

    assert.equal(findProperty(uncertain, 'readOnly')?.attribute, undefined);
    assert.equal(
      resolveAttribute(uncertain, 'label-text')?.property?.name,
      'labelText'
    );
    assert.equal(configuration(uncertain).attribute.kind, 'unresolved');
    assert.equal(
      capabilityStatus(uncertain, AnalysisCapability.attributes),
      'incomplete'
    );
    const issue = uncertain.analysis.issues.find(
      (item) => item.code === 'unsupported-syntax'
    );
    assert.equal(issue?.fileName, childFile);
    assert.equal(
      override.slice(issue?.range?.start, issue?.range?.end),
      'options'
    );
    assert.equal(
      (await session.memberType(uncertain.declarationEvidence.id, 'readOnly'))
        ?.text,
      'boolean'
    );
    const final = await enriched(await session.removeOverlays([childFile]));
    assert.equal(
      resolveAttribute(component(final, 'Child'), 'base-read-only')?.property
        ?.name,
      'readOnly'
    );
    assert.equal(resolveAttribute(uncertain, 'base-read-only'), undefined);
  });
}

for (const eagerness of ['eager', 'lazy'] as const) {
  test(`${eagerness} preserves canonical identifiers across inherited aliases and shifts`, async (t) => {
    const text = [
      "import {property} from 'lit/decorators.js';",
      '// 😀 Demo refresh',
      '@customElement("x-demo")',
      'export class Demo extends HTMLElement {',
      '  @property({attribute:"display-name"})',
      '  displayName?: string;',
      '  get total(){return 1;}',
      '  public async refresh(){}',
      '}',
      'customElements.define("x-demo",Demo);',
      'export class Derived extends Demo {}',
      'customElements.define("x-derived",Derived);',
    ].join('\r\n');
    const options = {
      mode: 'standalone' as const,
      currentDirectory: '/virtual',
      rootFiles: [childFile],
      files: Object.entries({...registryFiles, [childFile]: text}).map(
        ([fileName, text]) => ({fileName, text})
      ),
    };
    const lazy =
      eagerness === 'lazy'
        ? await createRegistrySession({...options, eagerness})
        : undefined;
    const session = lazy ?? (await createRegistrySession(options));
    t.onTestFinished(() => session.dispose());
    async function load() {
      if (!lazy) {
        return session.collect();
      }
      const indexed = await lazy.collectScope([childFile]);
      return lazy.enrich(
        indexed.components().map((record) => record.declarationEvidence.id)
      );
    }
    const first = await load();
    const base = component(first, 'Demo');
    const child = component(first, 'Derived');
    for (const name of ['Demo', 'displayName', 'total', 'refresh']) {
      const evidence =
        name === 'Demo'
          ? base.declarationEvidence
          : memberDeclaration(child, name);
      assert.ok(evidence?.identifierRange, name);
      const {range, identifierRange} = evidence;
      assert.equal(
        text.slice(identifierRange.start, identifierRange.end),
        name
      );
      assert.ok(
        range.start <= identifierRange.start && identifierRange.end <= range.end
      );
      const full = text.slice(range.start, range.end);
      if (name === 'displayName') {
        assert.equal(
          full,
          '@property({attribute:"display-name"})\r\n  displayName?: string;'
        );
        assert.equal(
          resolveAttribute(child, 'display-name')?.property?.name,
          name
        );
      } else if (name === 'Demo') {
        assert.ok(full.startsWith('@customElement'));
      } else if (name === 'refresh') {
        assert.equal(full, 'public async refresh(){}');
      }
    }
    const prefix = '// 😀\r\n';
    const original = base.declarationEvidence.identifierRange!.start;
    await session.update([{fileName: childFile, text: prefix + text}]);
    const shifted = component(await load(), 'Demo').declarationEvidence;
    assert.equal(shifted.id, base.declarationEvidence.id);
    assert.equal(shifted.identifierRange?.start, original + prefix.length);
    assert.equal(base.declarationEvidence.identifierRange!.start, original);
  });
}
