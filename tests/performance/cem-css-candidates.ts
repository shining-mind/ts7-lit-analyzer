import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {Artifacts} from '../../packages/cem-analyzer-ts7/dist/recovery/artifacts.js';
import {readManifest} from '../../packages/cem-analyzer-ts7/dist/recovery/manifest.js';
import {summarize} from './statistics.js';

const source = realpathSync(
  resolve(
    import.meta.dirname,
    '../fixtures/reference/node_modules/@material/web'
  )
);
const metadata = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
assert.equal(metadata.version, '2.5.0');
assert.equal(metadata.customElements, 'custom-elements.json');
const stock = readFileSync(join(source, metadata.customElements), 'utf8');
type CssProperty = {name: string};
type PublishedDeclaration = {
  name: string;
  kind: string;
  cssProperties?: CssProperty[];
};
type PublishedManifest = {
  schemaVersion: string;
  modules: {
    kind: string;
    path: string;
    declarations?: PublishedDeclaration[];
  }[];
};
const published = JSON.parse(stock) as PublishedManifest;
const modules = published.modules.flatMap(({kind, path, declarations = []}) => {
  const properties = declarations.flatMap(({name, kind, cssProperties}) =>
    cssProperties?.length ? [{name, kind, cssProperties}] : []
  );
  return properties.length ? [{kind, path, declarations: properties}] : [];
});
const compact = JSON.stringify({
  schemaVersion: published.schemaVersion,
  modules,
});
const expected = new Set(
  modules.flatMap(({declarations}) =>
    declarations.flatMap(({cssProperties}) =>
      cssProperties.map(({name}) => name)
    )
  )
);
assert.ok(expected.has('--container-color'));

function observe(root: string) {
  const work = {reads: 0, bytes: 0, parses: 0};
  const start = performance.now();
  const artifacts = new Artifacts(
    {
      observe(event, bytes = 0) {
        work[event]++;
        work.bytes += bytes;
      },
    },
    new Map()
  );
  const manifest = readManifest(artifacts, root, metadata);
  const names = manifest
    ? candidateNames(manifest.modules.values())
    : new Set();
  return {names, elapsed: performance.now() - start, work};
}

function candidateNames(
  declarationsByModule: Iterable<Record<string, unknown>[]>
) {
  const names = new Set();
  for (const declarations of declarationsByModule) {
    for (const declaration of declarations) {
      if (
        declaration.kind !== 'class' ||
        !Array.isArray(declaration.cssProperties)
      )
        continue;
      for (const property of declaration.cssProperties) {
        if (
          property !== null &&
          typeof property === 'object' &&
          typeof property.name === 'string' &&
          property.name.startsWith('--')
        )
          names.add(property.name);
      }
    }
  }
  return names;
}

const root = realpathSync(mkdtempSync(join(tmpdir(), 'lit-cem-css-')));
try {
  writeFileSync(join(root, 'custom-elements.json'), compact);
  const stockTrial = observe(source);
  const compactTrial = observe(root);
  for (const trial of [stockTrial, compactTrial])
    for (const value of Object.values(trial.work))
      assert.ok(Number.isSafeInteger(value) && value >= 0);
  assert.deepEqual(stockTrial.names, expected);
  assert.deepEqual(compactTrial.names, expected);
  const times = [];
  for (let index = 0; index < 20; index++) {
    const operations =
      index % 2 ? ['projection', 'stock'] : ['stock', 'projection'];
    const results = new Map(
      operations.map((operation) => [
        operation,
        observe(operation === 'stock' ? source : root),
      ])
    );
    const full = results.get('stock');
    const compact = results.get('projection');
    assert.ok(full);
    assert.ok(compact);
    assert.deepEqual(full.names, expected);
    assert.deepEqual(compact.names, expected);
    times.push({stock: [full.elapsed], projection: [compact.elapsed]});
  }
  console.log({
    package: metadata.name + '@' + metadata.version,
    publishedBytes: Buffer.byteLength(stock),
    publishedModules: published.modules.length,
    publishedWork: stockTrial.work,
    propertyProjectionBytes: Buffer.byteLength(compact),
    propertyProjectionModules: modules.length,
    candidateVariables: expected.size,
    projectedWork: compactTrial.work,
    lookupMs: summarize(times),
  });
} finally {
  rmSync(root, {recursive: true, force: true});
}
