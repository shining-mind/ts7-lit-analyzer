import assert from 'node:assert/strict';
import {test} from 'node:test';

import {
  SymbolFlags,
  TypeFlags,
  type Checker,
  type Symbol,
  type Type,
} from 'typescript/async';
import {
  SyntaxKind,
  type Expression,
  type ExpressionStatement,
  type Node,
  type TaggedTemplateExpression,
} from 'typescript/ast';

import {withSemanticTestProgram} from './semantic-test-program.js';

interface TagResolution {
  tag: string;
  fileName?: string;
  unknown: boolean;
}

function taggedTemplates(sourceFile: Node): TaggedTemplateExpression[] {
  const result: TaggedTemplateExpression[] = [];

  function visit(node: Node): void {
    if (node.kind === SyntaxKind.TaggedTemplateExpression) {
      result.push(node as TaggedTemplateExpression);
    }
    node.forEachChild(visit);
  }

  visit(sourceFile);
  return result;
}

async function resolveDeclaration(symbol: Symbol) {
  const handle = symbol.valueDeclaration ?? symbol.declarations[0];
  return handle ? await handle.resolve() : undefined;
}

async function resolveTag(
  checker: Checker,
  tag: Expression
): Promise<TagResolution> {
  let symbol = await checker.getSymbolAtLocation(tag);
  let unknown = symbol === undefined;

  while (symbol && symbol.flags & SymbolFlags.Alias) {
    const aliased = await checker.getImmediateAliasedSymbol(symbol);
    if (!aliased) {
      unknown = true;
      break;
    }
    symbol = aliased;
  }
  unknown ||= symbol ? await checker.isUnknownSymbol(symbol) : true;

  const declaration = symbol ? await resolveDeclaration(symbol) : undefined;
  return {
    tag: tag.getText(),
    ...(declaration ? {fileName: declaration.getSourceFile().fileName} : {}),
    unknown,
  };
}

function expressionAt(sourceFile: Node, name: string): Expression {
  let result: Expression | undefined;

  function visit(node: Node): void {
    if (node.kind === SyntaxKind.ExpressionStatement) {
      const expression = (node as ExpressionStatement).expression;
      if (expression.getText() === name) result = expression;
    }
    node.forEachChild(visit);
  }

  visit(sourceFile);
  assert.ok(result, `Missing expression: ${name}`);
  return result;
}

async function isStaticValue(type: Type): Promise<boolean> {
  const symbol = await type.getSymbol();
  const declaration = symbol ? await resolveDeclaration(symbol) : undefined;
  return (
    symbol?.name === 'StaticValue' &&
    declaration?.getSourceFile().fileName.endsWith('/static.d.ts') === true
  );
}

async function acceptsLegacyBooleanSource(type: Type): Promise<boolean> {
  if (type.flags & TypeFlags.Any) return true;
  const constituents = type.isUnionType() ? await type.getTypes() : [type];
  return constituents.every(
    (constituent) =>
      Boolean(
        constituent.flags &
        (TypeFlags.Boolean |
          TypeFlags.BooleanLiteral |
          TypeFlags.Null |
          TypeFlags.Undefined)
      ) === true
  );
}

async function hasCallableShape(
  checker: Checker,
  type: Type
): Promise<boolean> {
  if (type.flags & TypeFlags.Any) return true;
  if ((await type.getCallSignatures()).length > 0) return true;
  const handleEvent = await type.getProperty('handleEvent');
  const declaration = handleEvent
    ? await resolveDeclaration(handleEvent)
    : undefined;
  if (!handleEvent || !declaration) return false;
  const handleEventType = await checker.getTypeOfSymbolAtLocation(
    handleEvent,
    declaration
  );
  return (await handleEventType.getCallSignatures()).length > 0;
}

const packageFiles = {
  '/virtual/node_modules/lit-html/package.json': JSON.stringify({
    name: 'lit-html',
    type: 'module',
    exports: {
      '.': './index.d.ts',
      './static.js': './static.d.ts',
    },
  }),
  '/virtual/node_modules/lit-html/index.d.ts':
    'export declare const html: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;\n',
  '/virtual/node_modules/lit-html/static.d.ts': `
import {html as coreHtml} from './index.js';
export interface StaticValue { _$litStatic$: string; }
export declare const literal: (strings: TemplateStringsArray, ...values: unknown[]) => StaticValue;
export declare const unsafeStatic: (value: string) => StaticValue;
export declare const html: typeof coreHtml;
`,
  '/virtual/node_modules/lit/package.json': JSON.stringify({
    name: 'lit',
    type: 'module',
    exports: {
      '.': './index.d.ts',
      './static-html.js': './static-html.d.ts',
    },
  }),
  '/virtual/node_modules/lit/index.d.ts': "export {html} from 'lit-html';\n",
  '/virtual/node_modules/lit/static-html.d.ts':
    "export {html, literal, unsafeStatic} from 'lit-html/static.js';\n",
};

test('TS7 probe records raw/cooked template segments and expression ranges', async () => {
  const fileName = '/virtual/templates.ts';
  const source =
    'declare const html: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;\n' +
    "const value = 'x';\n" +
    'html`<p>Hello</p>`;\n' +
    'html`<p title="a\\nb">${value}</p>`;\n';

  await withSemanticTestProgram({[fileName]: source}, async ({program}) => {
    const sourceFile = await program.getSourceFile(fileName);
    assert.ok(sourceFile);
    const records = taggedTemplates(sourceFile).map((node) => {
      const template = node.template;
      const literals =
        template.kind === SyntaxKind.NoSubstitutionTemplateLiteral
          ? [template]
          : [
              template.head,
              ...template.templateSpans.map((span) => span.literal),
            ];
      const expressions =
        template.kind === SyntaxKind.TemplateExpression
          ? [...template.templateSpans].map((span) => ({
              text: span.expression.getText(),
              range: {
                start: span.expression.getStart(),
                end: span.expression.end,
              },
            }))
          : [];

      return {
        literals: literals.map((literal) => {
          const sourceText = literal.getText();
          const delimitedRawText =
            literal.kind === SyntaxKind.NoSubstitutionTemplateLiteral ||
            literal.kind === SyntaxKind.TemplateTail
              ? sourceText.slice(1, -1)
              : sourceText.slice(1, -2);
          return {
            rawText: literal.rawText ?? delimitedRawText,
            rawTextAvailable: literal.rawText !== undefined,
            cookedText: literal.text,
            sourceText,
            range: {start: literal.getStart(), end: literal.end},
          };
        }),
        expressions,
      };
    });

    assert.equal(records.length, 2);
    console.log(JSON.stringify({probe: 'raw-ast-shape', records}, null, 2));
    assert.deepEqual(records[0]?.literals[0]?.rawText, '<p>Hello</p>');
    assert.equal(records[0]?.literals[0]?.rawTextAvailable, false);
    assert.deepEqual(
      records[1]?.literals.map((literal) => literal.rawText),
      ['<p title="a\\nb">', '</p>']
    );
    assert.deepEqual(
      records[1]?.literals.map((literal) => literal.cookedText),
      ['<p title="a\nb">', '</p>']
    );
    assert.deepEqual(records[1]?.expressions, [
      {
        text: 'value',
        range: {
          start: source.indexOf('value}</p>'),
          end: source.indexOf('value}</p>') + 'value'.length,
        },
      },
    ]);

    console.log(
      JSON.stringify({probe: 'raw-cooked-and-ranges', records}, null, 2)
    );
  });
});

test('TS7 probe resolves tag aliases in batches and detects unresolved aliases', async () => {
  const fileName = '/virtual/tags.ts';
  const source = `
import {html as direct} from 'lit-html';
import {html as renamed} from 'lit';
import * as lit from 'lit';
import {html as reexported} from './barrel.js';
import {html as broken} from './missing.js';
import {html as staticHtml} from 'lit/static-html.js';
function html(strings: TemplateStringsArray) { return strings; }
direct\`<p></p>\`;
renamed\`<p></p>\`;
lit.html\`<p></p>\`;
reexported\`<p></p>\`;
broken\`<p></p>\`;
staticHtml\`<p></p>\`;
html\`<p></p>\`;
`;
  const barrelFileName = '/virtual/barrel.ts';
  const middleFileName = '/virtual/middle.ts';

  await withSemanticTestProgram(
    {
      ...packageFiles,
      [fileName]: source,
      [barrelFileName]: "export {html} from './middle.js';\n",
      [middleFileName]: "export {html} from 'lit';\n",
    },
    async ({program}) => {
      const sourceFile = await program.getSourceFile(fileName);
      assert.ok(sourceFile);
      const tags = taggedTemplates(sourceFile).map((node) => node.tag);
      const symbols = await program
        .getProject()
        .checker.getSymbolAtLocation(tags);
      assert.equal(symbols.length, tags.length);

      const resolutions: TagResolution[] = [];
      for (const tag of tags) {
        resolutions.push(await resolveTag(program.getProject().checker, tag));
      }

      assert.deepEqual(
        resolutions.map(({fileName, unknown}) => ({fileName, unknown})),
        [
          {
            fileName: '/virtual/node_modules/lit-html/index.d.ts',
            unknown: false,
          },
          {
            fileName: '/virtual/node_modules/lit-html/index.d.ts',
            unknown: false,
          },
          {
            fileName: '/virtual/node_modules/lit-html/index.d.ts',
            unknown: false,
          },
          {
            fileName: '/virtual/node_modules/lit-html/index.d.ts',
            unknown: false,
          },
          {fileName, unknown: true},
          {
            fileName: '/virtual/node_modules/lit-html/static.d.ts',
            unknown: false,
          },
          {fileName, unknown: false},
        ]
      );
      console.log(
        JSON.stringify({probe: 'tag-resolution', resolutions}, null, 2)
      );
    }
  );
});

test('TS7 probe classifies StaticValue, boolean unions, and event listener shapes', async () => {
  const fileName = '/virtual/types.ts';
  const source = `
import {literal, unsafeStatic} from 'lit-html/static.js';
const staticLiteral = literal\`div\`;
const staticUnsafe = unsafeStatic('div');
const ordinary = 'value';
const nullableBoolean: boolean | null | undefined = true;
const text: string = 'no';
const fn = () => {};
const listener = {handleEvent(event: Event) { void event; }};
const noncallable = 123;
staticLiteral;
staticUnsafe;
ordinary;
nullableBoolean;
text;
fn;
listener;
noncallable;
`;

  await withSemanticTestProgram(
    {...packageFiles, [fileName]: source},
    async ({program}) => {
      const sourceFile = await program.getSourceFile(fileName);
      assert.ok(sourceFile);
      const expressions = [
        'staticLiteral',
        'staticUnsafe',
        'ordinary',
        'nullableBoolean',
        'text',
        'fn',
        'listener',
        'noncallable',
      ].map((name) => expressionAt(sourceFile, name));
      const types = await program
        .getProject()
        .checker.getTypeAtLocation(expressions);
      assert.equal(types.length, expressions.length);

      const staticValues: boolean[] = [];
      const booleanSources: boolean[] = [];
      const callableShapes: boolean[] = [];
      for (const type of types) {
        staticValues.push(await isStaticValue(type));
        booleanSources.push(await acceptsLegacyBooleanSource(type));
        callableShapes.push(
          await hasCallableShape(program.getProject().checker, type)
        );
      }

      assert.deepEqual(staticValues, [
        true,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
      ]);
      assert.deepEqual(booleanSources.slice(3, 5), [true, false]);
      assert.deepEqual(callableShapes.slice(5), [true, true, false]);
      console.log(
        JSON.stringify(
          {
            probe: 'type-operations',
            staticValues,
            booleanSources,
            callableShapes,
          },
          null,
          2
        )
      );
    }
  );
});
