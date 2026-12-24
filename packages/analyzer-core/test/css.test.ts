import assert from 'node:assert/strict';
import {test} from 'vitest';
import {
  AnalysisCapability,
  capabilityStatus,
  createRegistrySession,
  createTemplateAnalysisSession,
  stylesheetHasPartReceivers,
} from '@ts7-lit-analyzer/analyzer-core';

const app = '/app/view.ts';
const card = '/app/card.ts';
const other = '/app/other.ts';
const component = `/** Card documentation.
 * @csspart label - Card label
 * @csspart icon - Card icon
 * @cssprop --card-ink - Card ink
 */
export class Card extends HTMLElement {}
customElements.define('x-card', Card);`;
const peer = `/** @cssprop --shared-ink - Shared ink */
export class Other extends HTMLElement {}
customElements.define('x-other', Other);`;
const source = [
  'declare const width: number;',
  'sheet`/* 😀 */ x-card.primary::part(label missing) { color: var(--card-ink); width: ${width}px; backg }`;',
  'sheet`x-card::part(la`;',
  'sheet`x-car`;',
  'sheet`:root { --local: #123; } x-card { color: var(--local); background: var(--shared-ink) }`;',
  'sheet`x-card .child::part(missing) { color: blue }`;',
  'sheet`/* x-card::part(missing) */ x-card::part(${width}) { width: ${width}%; other-typo: 0 }`;',
  'view`<!-- @ts-ignore --><style>a { muted-typo: 0 }</style><style>a { style-typo: 0; color: rgb(1, 2, 3) }</style>`;',
  'sass`$ink: #aabbcc; x-card { &:hover { color: $ink } }`;',
  'sheet`a { color: var(--sh) }`;',
  'sheet`a { \\u0065scaped-typo: 0; color: \\u0023fff }`;',
].join('\r\n');

for (const eagerness of ['eager', 'lazy'] as const) {
  test(`${eagerness} stylesheet services map diagnostics, part metadata, navigation and color edits`, async (t) => {
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness,
      currentDirectory: '/app',
      rootFiles: [app, card, other],
      files: [
        {fileName: app, text: source},
        {fileName: card, text: component},
        {fileName: other, text: peer},
      ],
    });
    t.onTestFinished(() => registry.dispose());
    const options = {
      htmlTemplateTags: ['view'],
      cssTemplateTags: ['sheet'],
      scssTemplateTags: ['sass'],
    };
    const session = createTemplateAnalysisSession(registry, options);
    const words = (range: {start: number; end: number}) =>
      source.slice(range.start, range.end);
    const at = (text: string, delta = 0) =>
      source.indexOf(text) + text.length + delta;
    const result = await session.analyzeFile(app);
    const names = result.diagnostics.map(({range}) => words(range));
    assert.deepEqual(
      names.filter((name) => name === 'missing'),
      ['missing']
    );
    assert.ok(names.includes('other-typo'));
    assert.ok(names.includes('style-typo'));
    assert.ok(names.includes('\\u0065scaped-typo'));
    assert.ok(!names.includes('muted-typo'));
    assert.equal(
      result.cssDocuments.some(({language}) => language === 'scss'),
      true
    );

    const parts = await session.complete(app, at('sheet`x-card::part(la'));
    assert.deepEqual(
      parts.map(({label}) => label),
      ['label']
    );
    const tag = (await session.complete(app, at('sheet`x-car`', -1))).find(
      ({label}) => label === 'x-card'
    );
    assert.ok(tag);
    assert.equal(words(tag.range), 'x-car');
    const property = (await session.complete(app, at('backg'))).find(
      ({label}) => label === 'background'
    );
    assert.ok(property);
    assert.equal(words(property.range), 'backg');
    const tagHover = await session.hover(app, at('x-card.primary', -9));
    assert.match(tagHover?.documentation ?? '', /Card documentation/);
    const partHover = await session.hover(app, at('::part(label', -2));
    assert.equal(partHover?.documentation, 'Card label');
    const variableHover = await session.hover(app, at('var(--card-ink', -2));
    assert.equal(variableHover?.documentation, 'Card ink');
    assert.equal(
      (await session.definition(app, at('x-card.primary', -10)))?.target
        .fileName,
      card
    );
    assert.equal(
      (await session.definition(app, at('var(--card-ink', -2)))?.target
        .fileName,
      card
    );
    assert.equal(
      (await session.definition(app, at('var(--shared-ink', -2)))?.target
        .fileName,
      eagerness === 'eager' ? other : undefined
    );
    const local = await session.definition(app, at('var(--local', -2));
    assert.ok(local?.target.identifierRange);
    assert.equal(words(local.target.identifierRange), '--local');
    assert.equal(local.target.identifierRange.start, source.indexOf('--local'));
    assert.deepEqual(
      (await session.complete(app, at('var(--sh) }', -3)))
        .filter(({label}) => label === '--shared-ink')
        .map(({documentation}) => documentation),
      eagerness === 'eager' ? ['Shared ink'] : []
    );
    if (eagerness === 'lazy') {
      const record = registry.current()?.byTagName('x-other');
      assert.ok(record);
      assert.equal(
        capabilityStatus(record, AnalysisCapability.css),
        'not-collected'
      );
    }

    assert.deepEqual(await session.complete(app, at('${width}', -3)), []);
    const colors = await session.documentColors(app);
    assert.deepEqual(
      colors.map(({range}) => words(range)),
      ['#123', 'blue', 'rgb(1, 2, 3)', '#aabbcc']
    );
    const color = colors[2]!;
    const replacements = await session.colorPresentations(app, color.range, {
      red: 0,
      green: 1,
      blue: 0,
      alpha: 1,
    });
    assert.ok(replacements.length);
    assert.ok(
      replacements.every(({edit}) => words(edit.range) === 'rgb(1, 2, 3)')
    );
    assert.deepEqual(
      await session.colorPresentations(
        app,
        {start: color.range.start + 1, end: color.range.end},
        color.color
      ),
      []
    );
    assert.ok(result.diagnostics.every(({severity}) => severity === 'warning'));
    const strict = await createTemplateAnalysisSession(registry, {
      ...options,
      strict: true,
    }).analyzeFile(app);
    assert.ok(strict.diagnostics.every(({severity}) => severity === 'error'));
    const off = await createTemplateAnalysisSession(registry, {
      ...options,
      strict: true,
      rules: {'no-invalid-css': 'off'},
    }).analyzeFile(app);
    assert.deepEqual(off.diagnostics, []);

    await registry.update([
      {
        fileName: card,
        text: component
          .replace('@csspart label', '@csspart layer')
          .replace('--card-ink', '--updated-ink'),
      },
    ]);
    const next = await session.analyzeFile(app);
    assert.ok(
      next.diagnostics.some(({message}) =>
        message.includes("'label' is not documented")
      )
    );
    assert.equal(
      await session.definition(app, at('var(--card-ink', -2)),
      undefined
    );
  });
}

test('standalone stylesheet demand needs a static receiver on the compound', () => {
  for (const language of ['css', 'scss'] as const) {
    assert.equal(
      stylesheetHasPartReceivers('x-card.selected::part(', language),
      true
    );
    assert.equal(
      stylesheetHasPartReceivers(
        'x-card > x-button::part(label icon) {}',
        language
      ),
      true
    );
    for (const text of [
      '.card::part(label) {}',
      'x-card .child::part(label) {}',
      '/* x-card::part(label) */',
      'a { content: "x-card::part(label)"; }',
    ]) {
      assert.equal(stylesheetHasPartReceivers(text, language), false, text);
    }
  }
});

test('ambiguous variables have no target unless a direct receiver disambiguates them', async (t) => {
  const text =
    'sheet`x-card {color:var(--card-ink)} x-card > x-other {color:var(--card-ink)} x-card .child {color:var(--card-ink)} x-missing::part(unknown) {}`;' +
    'sheet`a { ${shared}; color: var(--); }`;';
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'eager',
    currentDirectory: '/app',
    rootFiles: [app, card, other],
    files: [
      {fileName: app, text},
      {fileName: card, text: component},
      {fileName: other, text: peer.replace('--shared-ink', '--card-ink')},
    ],
  });
  t.onTestFinished(() => registry.dispose());
  const session = createTemplateAnalysisSession(registry, {
    cssTemplateTags: ['sheet'],
  });
  assert.equal(
    (await session.definition(app, text.indexOf('--card') + 3))?.target
      .fileName,
    card
  );
  const child = text.indexOf('--card', text.indexOf('x-other'));
  assert.equal(
    (await session.definition(app, child + 3))?.target.fileName,
    other
  );
  const items = await session.complete(app, text.indexOf('var(--)') + 6);
  assert.ok(items.some(({label}) => label === '--card-ink'));
  assert.ok(!items.some(({label}) => label === '--x'));
  assert.equal(
    await session.definition(app, text.lastIndexOf('--card') + 3),
    undefined
  );
  assert.ok(
    !(await session.analyzeFile(app)).diagnostics.some(({message}) =>
      message.includes('not documented')
    )
  );
});
