import assert from 'node:assert/strict';
import {test} from 'vitest';
import {
  withAnalyzerWork,
  type AnalyzerWork,
  type ManifestClassDocumentation,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {componentEntry, successorView} from '../dist/registry.js';
import {declarationsIn, evidence} from '../dist/template/semantics/evidence.js';

import {
  AnalysisCapability,
  capabilityStatus,
  createRegistryView,
  findEvent,
  findMember,
  findProperty,
  findSlot,
  memberDeclaration,
  optionalMetadataCoverage,
  resolveAttribute,
  superclassReference,
  type DiscoveryResult,
  type WebComponentRecord,
} from '@ts7-lit-analyzer/analyzer-core';

const project = {id: 'registry-test', currentDirectory: '/virtual'};

function makeRecord(
  overrides: {
    name?: string;
    tagName?: string;
    declarationId?: string;
    fileName?: string;
    registrations?: WebComponentRecord['registrations'];
    members?: WebComponentRecord['members'];
    declaration?: Partial<WebComponentRecord['declaration']>;
    analysis?: Partial<WebComponentRecord['analysis']>;
  } = {}
): WebComponentRecord {
  const name = overrides.name ?? 'TestElement';
  const fileName = overrides.fileName ?? '/virtual/test-element.ts';
  return {
    declaration: {
      kind: 'class',
      name,
      customElement: true,
      ...(overrides.tagName ? {tagName: overrides.tagName} : {}),
      members: [],
      attributes: [],
      events: [],
      slots: [],
      ...overrides.declaration,
    },
    declarationEvidence: {
      id: overrides.declarationId ?? `${fileName}#${name}`,
      fileName,
      range: {start: 0, end: 10},
    },
    project,
    registrations: overrides.registrations ?? [],
    members: overrides.members ?? [],
    analysis: {
      complete: AnalysisCapability.all,
      incomplete: 0,
      issues: [],
      ...overrides.analysis,
    },
  };
}

function makeResult(
  components: WebComponentRecord[],
  overrides: Partial<DiscoveryResult> = {}
): DiscoveryResult {
  return {
    project,
    snapshotId: 'snapshot-1',
    generation: 1,
    components,
    issues: [],
    containsOverlays: false,
    overlayFiles: [],
    ...overrides,
  };
}

test('registry contracts adopt engine records and survive JSON round-trip', () => {
  const vanilla = makeRecord({name: 'VanillaElement', tagName: 'x-vanilla'});
  const lit = makeRecord({name: 'LitElement', tagName: 'x-lit'});
  const result = makeResult([vanilla, lit]);
  const revived = JSON.parse(JSON.stringify(result)) as DiscoveryResult;
  const view = createRegistryView(revived);
  assert.equal(view.byTagName('x-vanilla')?.declaration.name, 'VanillaElement');
  assert.equal(view.byTagName('x-lit')?.declaration.name, 'LitElement');
  assert.deepEqual(view.components(), revived.components);
});

test('view exposes snapshot identity and overlay provenance', () => {
  const view = createRegistryView(
    makeResult([makeRecord()], {
      snapshotId: 'snapshot-9',
      generation: 4,
      containsOverlays: true,
      overlayFiles: ['/virtual/edited.ts'],
      issues: [{code: 'unresolved-module', message: 'missing'}],
    })
  );
  assert.equal(view.project.id, project.id);
  assert.equal(view.snapshotId, 'snapshot-9');
  assert.equal(view.generation, 4);
  assert.equal(view.containsOverlays, true);
  assert.deepEqual(view.overlayFiles, ['/virtual/edited.ts']);
  assert.equal(view.issues.length, 1);
});

test('view forwards the optional module-resolution fallback count', () => {
  const instrumented = createRegistryView(
    makeResult([], {moduleResolutionFallbackCount: 3})
  );
  const uninstrumented = createRegistryView(makeResult([]));

  assert.equal(instrumented.moduleResolutionFallbackCount, 3);
  assert.equal('moduleResolutionFallbackCount' in uninstrumented, false);
});

test('resolves components by registered tag and declaration identity with explicit misses', () => {
  const record = makeRecord({
    name: 'RegisteredElement',
    registrations: [
      {
        tagName: 'x-registered',
        fileName: '/virtual/register.ts',
        range: {start: 0, end: 5},
        scope: 'global',
        strategy: 'vanilla',
      },
    ],
  });
  const view = createRegistryView(makeResult([record]));
  assert.equal(view.byTagName('x-registered'), record);
  assert.equal(view.byDeclarationId(record.declarationEvidence.id), record);
  assert.equal(view.byTagName('x-missing'), undefined);
  assert.equal(view.byDeclarationId('missing#Id'), undefined);
});

test('a scoped implementation decision displaces only the matching manifest attribute', () => {
  const module = '/virtual/library/card.js';
  const fileName = '/virtual/library/card.d.ts';
  const manifest: ManifestClassDocumentation = {
    className: 'Card',
    module,
    declarationFile: fileName,
    packageRoot: '/virtual/library',
    tags: ['x-card'],
    properties: [{name: 'variant'}, {name: 'pending'}, {name: 'tone'}],
    attributes: [
      {name: 'appearance', field: 'variant'},
      {name: 'pending', field: 'pending'},
      {name: 'tone-name', field: 'tone'},
    ],
    events: [{name: 'updated', declaredBy: {module, className: 'Card'}}],
    slots: [{name: 'headline'}],
    cssParts: [{name: 'content'}],
    cssProperties: [
      {name: '--card-color', declaredBy: {module, className: 'Card'}},
    ],
    cssStates: [],
  };
  const documentation = [manifest];
  const provisional = componentEntry(undefined, documentation, 'x-card');
  assert.equal(provisional?.source, 'manifest');
  const other = {...manifest, declarationFile: '/virtual/copy/card.d.ts'};
  assert.equal(
    componentEntry(undefined, [manifest, other], 'x-card'),
    undefined
  );

  const indexed = makeRecord({
    name: 'Card',
    tagName: 'x-card',
    fileName,
    analysis: {complete: AnalysisCapability.registration},
  });
  const partial = componentEntry(
    createRegistryView(makeResult([indexed])),
    documentation,
    'x-card'
  );
  assert.equal(partial?.source, 'mixed');
  assert.deepEqual(partial.documentation, manifest);

  const owner = indexed.declarationEvidence.id;
  const confirmed: WebComponentRecord = {
    ...indexed,
    bindingEvidence: [
      {
        source: 'implementation',
        owner,
        fileName: module,
        memberName: 'variant',
        name: 'variant-name',
        status: 'confirmed',
      },
      {
        source: 'implementation',
        owner,
        fileName: module,
        memberName: 'pending',
        status: 'disabled',
      },
      {
        source: 'implementation',
        owner,
        fileName: module,
        memberName: 'tone',
        status: 'unverified',
      },
    ],
  };
  const verified = createRegistryView(makeResult([confirmed], {generation: 2}));
  const merged = componentEntry(verified, [other, manifest], 'x-card');
  assert.equal(merged?.source, 'mixed');
  assert.equal(merged.component, confirmed);
  assert.equal(verified.byTagName('x-card'), confirmed);
  assert.deepEqual(merged.documentation, {
    ...manifest,
    attributes: [{name: 'tone-name', field: 'tone'}],
  });
  const exhaustive = createRegistryView(
    makeResult([{...confirmed, publicFields: ['variant']}], {generation: 3})
  );
  const pruned = componentEntry(exhaustive, documentation, 'x-card');
  assert.equal(pruned?.source, 'mixed');
  assert.deepEqual(pruned.documentation.properties, [{name: 'variant'}]);
  assert.deepEqual(pruned.documentation.attributes, []);
  assert.deepEqual(pruned.documentation.events, manifest.events);
  assert.deepEqual(partial.documentation, manifest);
  assert.equal(
    componentEntry(verified, [other], 'x-card')?.source,
    'discovery'
  );
  assert.equal(
    componentEntry(createRegistryView(makeResult([])), documentation, 'x-card'),
    undefined
  );
});

test('a renamed barrel route and a verified superclass retain their own documentation', () => {
  const packageRoot = '/virtual/library';
  const module = packageRoot + '/dist/card.js';
  const fileName = packageRoot + '/dist/card.d.ts';
  const barrel = packageRoot + '/dist/index.d.ts';
  const baseModule = packageRoot + '/dist/base.js';
  const event = {
    name: 'opened',
    declaredBy: {module: baseModule, className: 'Base'},
  };
  const manifest: ManifestClassDocumentation = {
    className: 'Card',
    packageRoot,
    module,
    reexports: [{module: barrel, name: 'PublicCard'}],
    tags: ['x-card'],
    description: 'Documented card.',
    properties: [],
    attributes: [],
    events: [event],
    slots: [],
    cssParts: [],
    cssProperties: [],
    cssStates: [],
  };
  const canonical = makeRecord({name: 'Card', tagName: 'x-card', fileName});
  const base = {
    declarationId: packageRoot + '/dist/base.d.ts#Base',
    declarationFile: packageRoot + '/dist/base.d.ts',
    module: baseModule,
    className: 'Base',
    packageRoot,
  };
  const record: WebComponentRecord = {
    ...canonical,
    consumerProvenance: [{module: barrel, exportName: 'PublicCard'}],
    manifestClassEvidence: [
      {
        declarationId: canonical.declarationEvidence.id,
        declarationFile: fileName,
        module,
        className: 'Card',
        packageRoot,
      },
      base,
    ],
  };
  const entry = (component: WebComponentRecord) =>
    componentEntry(
      createRegistryView(makeResult([component])),
      [manifest],
      'x-card'
    );
  const accepted = entry(record);
  assert.equal(accepted?.source, 'mixed');
  assert.equal(accepted.documentation.description, manifest.description);
  assert.deepEqual(accepted.documentation.events, [event]);
  assert.equal(
    entry({
      ...record,
      consumerProvenance: [{module: barrel, exportName: 'OtherCard'}],
    })?.source,
    'discovery'
  );

  const otherBase = {
    ...base,
    module: packageRoot + '/dist/other/base.js',
    declarationFile: packageRoot + '/dist/other/base.d.ts',
    declarationId: packageRoot + '/dist/other/base.d.ts#Base',
  };
  const unrelated = entry({
    ...record,
    manifestClassEvidence: [record.manifestClassEvidence![0], otherBase],
  });
  assert.equal(unrelated?.source, 'mixed');
  assert.deepEqual(unrelated.documentation.events, []);
});

test('registration positions follow moved declarations without retaining old records', () => {
  const first = makeRecord({
    name: 'Owner',
    tagName: 'x-primary',
    registrations: [
      {
        tagName: 'x-alias',
        fileName: 'register.ts',
        range: {start: 10, end: 15},
        scope: 'global',
        strategy: 'vanilla',
      },
    ],
  });
  const unrelated = makeRecord({
    name: 'Other',
    tagName: 'x-other',
    fileName: 'other.ts',
  });
  const view = createRegistryView(makeResult([first, unrelated]));
  assert.equal(evidence(view).conflicts.size, 0);
  const moved = {
    ...first,
    declarationEvidence: {
      ...first.declarationEvidence,
      range: {start: 20, end: 40},
    },
    registrations: first.registrations.map((site) => ({
      ...site,
      range: {start: 21, end: 25},
    })),
  };
  const measure = (components: WebComponentRecord[], previous = view) => {
    const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
    return withAnalyzerWork(work, () => {
      const current = successorView(
        makeResult(components, {generation: previous.generation + 1}),
        previous
      );
      const conflicts = evidence(current).conflicts;
      return {current, conflicts, counts: work.counts};
    });
  };
  const {current, counts} = measure([moved, unrelated]);
  assert.equal(counts.lookupRecords, 0);
  assert.equal(counts.templateLookupRecords, 0);
  assert.equal(current.byDeclarationId(first.declarationEvidence.id), moved);
  assert.equal(current.byTagName('x-primary'), moved);
  assert.equal(current.byTagName('x-alias'), moved);
  assert.deepEqual(
    declarationsIn(current, first.declarationEvidence.fileName),
    [moved]
  );
  assert.deepEqual(declarationsIn(view, first.declarationEvidence.fileName), [
    first,
  ]);
  assert.equal(view.byTagName('x-alias'), first);
  const updated = (
    site: Partial<WebComponentRecord['registrations'][number]>
  ) => ({...moved, registrations: [{...moved.registrations[0], ...site}]});
  const scoped = measure([updated({scope: 'custom'}), unrelated], current);
  assert.ok(scoped.conflicts.has('x-alias'));
  const renamed = measure([updated({tagName: 'x-new'}), unrelated], current);
  assert.equal(renamed.current.byTagName('x-alias'), undefined);
  assert.equal(
    renamed.current.byTagName('x-new'),
    renamed.current.components()[0]
  );
  const duplicate = updated({tagName: 'x-other'});
  const a = measure([duplicate, unrelated], current);
  const b = measure([unrelated, duplicate], a.current);
  assert.equal(a.current.byTagName('x-other'), duplicate);
  assert.equal(b.current.byTagName('x-other'), unrelated);
  assert.ok(b.conflicts.has('x-other'));
  const elsewhere = makeRecord({
    name: 'Elsewhere',
    tagName: 'x-primary',
    fileName: 'elsewhere.ts',
  });
  const changed = measure([elsewhere, unrelated], current);
  assert.equal(
    changed.current.byDeclarationId(first.declarationEvidence.id),
    undefined
  );
  assert.deepEqual(declarationsIn(changed.current, 'elsewhere.ts'), [
    elsewhere,
  ]);
  assert.equal(evidence(current).conflicts.size, 0);
});

test('resolves attribute aliases to their property', () => {
  const record = makeRecord({
    declaration: {
      members: [{kind: 'field', name: 'noFocusTrap', type: {text: 'boolean'}}],
      attributes: [{name: 'no-focus-trap', fieldName: 'noFocusTrap'}],
    },
  });
  const resolution = resolveAttribute(record, 'no-focus-trap');
  assert.equal(resolution?.attribute.name, 'no-focus-trap');
  assert.equal(resolution?.property?.name, 'noFocusTrap');
  assert.equal(findProperty(record, 'noFocusTrap')?.type?.text, 'boolean');
  assert.equal(findMember(record, 'noFocusTrap')?.kind, 'field');
  assert.equal(resolveAttribute(record, 'missing'), undefined);
});

test('exposes documented events and slots and inheritance references', () => {
  const record = makeRecord({
    declaration: {
      events: [{name: 'open', type: {text: 'Event'}}],
      slots: [{name: 'header', description: 'Header.'}],
      superclass: {name: 'Dialog', package: 'dep', module: '/dep/dialog.d.ts'},
    },
    members: [
      {
        memberName: 'inherited',
        declaration: {
          id: '/dep/dialog.d.ts#Dialog.inherited',
          fileName: '/dep/dialog.d.ts',
          range: {start: 1, end: 2},
        },
      },
    ],
  });
  assert.equal(findEvent(record, 'open')?.name, 'open');
  assert.equal(findEvent(record, 'missing'), undefined);
  assert.equal(findSlot(record, 'header')?.description, 'Header.');
  assert.deepEqual(superclassReference(record), {
    name: 'Dialog',
    package: 'dep',
    module: '/dep/dialog.d.ts',
  });
  assert.equal(
    memberDeclaration(record, 'inherited')?.fileName,
    '/dep/dialog.d.ts'
  );
});

test('surfaces per-capability completeness including not-collected', () => {
  const complete = makeRecord();
  const incomplete = makeRecord({
    analysis: {
      complete: 0,
      incomplete: AnalysisCapability.semantics,
      issues: [{code: 'semantic-error-type', message: 'unresolved'}],
    },
  });
  const notCollected = makeRecord({analysis: {complete: 0, incomplete: 0}});
  assert.equal(
    capabilityStatus(complete, AnalysisCapability.semantics),
    'complete'
  );
  assert.equal(
    capabilityStatus(incomplete, AnalysisCapability.semantics),
    'incomplete'
  );
  assert.equal(
    capabilityStatus(notCollected, AnalysisCapability.semantics),
    'not-collected'
  );
});

test('empty optional metadata is undocumented, never confirmed absence', () => {
  const undocumented = makeRecord();
  const documented = makeRecord({
    declaration: {slots: [{name: '', description: 'Default.'}]},
  });
  const notCollected = makeRecord({analysis: {complete: 0, incomplete: 0}});
  assert.equal(
    optionalMetadataCoverage(undocumented, AnalysisCapability.slots),
    'undocumented'
  );
  assert.equal(
    optionalMetadataCoverage(documented, AnalysisCapability.slots),
    'documented'
  );
  assert.equal(
    optionalMetadataCoverage(notCollected, AnalysisCapability.slots),
    'not-collected'
  );
});

test('successor view replaces data while unaffected records are structurally reused', () => {
  const unaffected = makeRecord({name: 'Unaffected', tagName: 'x-unaffected'});
  const affected = makeRecord({name: 'Affected', tagName: 'x-affected'});
  const first = createRegistryView(makeResult([unaffected, affected]));

  const updatedAffected = makeRecord({
    name: 'Affected',
    tagName: 'x-affected',
    declaration: {
      members: [{kind: 'field', name: 'count', type: {text: 'string'}}],
    },
  });
  const successor = createRegistryView(
    makeResult([unaffected, updatedAffected], {
      snapshotId: 'snapshot-2',
      generation: 2,
    })
  );

  assert.equal(successor.snapshotId, 'snapshot-2');
  assert.equal(successor.byTagName('x-unaffected'), unaffected);
  assert.equal(first.byTagName('x-unaffected'), unaffected);
  assert.equal(
    findProperty(successor.byTagName('x-affected')!, 'count')?.type?.text,
    'string'
  );
  assert.equal(first.byTagName('x-affected'), affected);
});
