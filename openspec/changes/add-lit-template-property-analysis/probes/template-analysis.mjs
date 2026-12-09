import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '../../../../packages/analyzer-core/dist/index.js';
import {parseLitTemplate} from '../../../../packages/analyzer-core/dist/template/lit-document.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../tests/fixtures/legacy/', import.meta.url)
);
const consumerFile = join(fixtureDirectory, 'src/incompatible-type-binding.ts');
const counterFile = join(fixtureDirectory, 'src/counter-element.ts');
const options = {
  mode: 'standalone',
  currentDirectory: fixtureDirectory,
  rootFiles: [consumerFile, counterFile],
};

async function measure(registry, operation) {
  await registry.resetTimingInfo();
  const before = await registry.getTimingInfo();
  const startedAt = performance.now();
  const value = await operation();
  const after = await registry.getTimingInfo();
  return {
    value,
    wallMs: performance.now() - startedAt,
    requestCount: after.totals.requestCount - before.totals.requestCount,
    roundTripMs: after.totals.roundTripMs - before.totals.roundTripMs,
    serverTimeMs: after.totals.serverTimeMs - before.totals.serverTimeMs,
    transportOverheadMs:
      after.totals.transportOverheadMs - before.totals.transportOverheadMs,
    bytesSent: after.totals.bytesSent - before.totals.bytesSent,
    bytesReceived: after.totals.bytesReceived - before.totals.bytesReceived,
  };
}

const normalRegistry = await createRegistrySession(options);
let normalTimingRetrievals = 0;
const normalProxy = new Proxy(normalRegistry, {
  get(target, property, receiver) {
    const value = Reflect.get(target, property, receiver);
    if (property === 'getTimingInfo') {
      return () => {
        normalTimingRetrievals++;
        return value.call(target);
      };
    }
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
const normalSession = createTemplateAnalysisSession(normalProxy);
const normal = await normalSession.analyzeFile(consumerFile);
assert.equal(normal.diagnostics.length, 1);
assert.equal(normalTimingRetrievals, 0);
await normalRegistry.dispose();

const registry = await createRegistrySession({...options, collectTiming: true});
try {
  const extracted = await measure(registry, () =>
    registry.extractTaggedTemplates(consumerFile)
  );
  assert.equal(extracted.value.length, 2);

  const html = await measure(registry, async () =>
    extracted.value.map((record) => parseLitTemplate(record))
  );
  assert.equal(html.requestCount, 0);

  const session = createTemplateAnalysisSession(registry);
  const analysis = await measure(registry, () =>
    session.analyzeFile(consumerFile)
  );
  assert.equal(analysis.value.diagnostics.length, 1);

  const warmAnalysis = await measure(registry, () =>
    session.analyzeFile(consumerFile)
  );
  assert.equal(warmAnalysis.value.diagnostics.length, 1);

  const source = await readFile(consumerFile, 'utf8');
  const hoverPosition = source.lastIndexOf('.count') + 2;
  const hover = await measure(registry, () =>
    session.hoverProperty(consumerFile, hoverPosition)
  );
  assert.equal(hover.value.typeText, 'number');

  console.log(
    JSON.stringify(
      {
        probe: 'template-analysis',
        node: process.version,
        platform: `${process.platform}/${process.arch}`,
        fixture: 'tests/fixtures/legacy counter-element',
        normal: {
          diagnostics: normal.diagnostics.length,
          timingRetrievals: normalTimingRetrievals,
        },
        extraction: {
          templates: extracted.value.length,
          wallMs: extracted.wallMs,
          requestCount: extracted.requestCount,
          roundTripMs: extracted.roundTripMs,
          bytesSent: extracted.bytesSent,
          bytesReceived: extracted.bytesReceived,
        },
        virtualDocumentAndHtml: {
          documents: html.value.length,
          wallMs: html.wallMs,
          requestCount: html.requestCount,
        },
        analysis: {
          diagnostics: analysis.value.diagnostics.length,
          wallMs: analysis.wallMs,
          requestCount: analysis.requestCount,
          roundTripMs: analysis.roundTripMs,
          serverTimeMs: analysis.serverTimeMs,
          transportOverheadMs: analysis.transportOverheadMs,
          bytesSent: analysis.bytesSent,
          bytesReceived: analysis.bytesReceived,
        },
        warmAnalysis: {
          diagnostics: warmAnalysis.value.diagnostics.length,
          wallMs: warmAnalysis.wallMs,
          requestCount: warmAnalysis.requestCount,
          roundTripMs: warmAnalysis.roundTripMs,
          bytesSent: warmAnalysis.bytesSent,
          bytesReceived: warmAnalysis.bytesReceived,
        },
        hover: {
          typeText: hover.value.typeText,
          wallMs: hover.wallMs,
          requestCount: hover.requestCount,
          roundTripMs: hover.roundTripMs,
          bytesSent: hover.bytesSent,
          bytesReceived: hover.bytesReceived,
        },
      },
      null,
      2
    )
  );
} finally {
  await registry.dispose();
}
