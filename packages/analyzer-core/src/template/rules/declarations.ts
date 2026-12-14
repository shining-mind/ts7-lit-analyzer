import {TypeFlags, SymbolFlags, type Type} from 'typescript/async';
import {
  isCallExpression,
  isClassDeclaration,
  isClassExpression,
  isPropertyDeclaration,
  isGetAccessorDeclaration,
  isSetAccessorDeclaration,
  isDecorator,
  isIdentifier,
  isPropertyAccessExpression,
  isStringLiteralLikeNode,
  isPrivateIdentifier,
  SyntaxKind,
  type Node,
  type SourceFile,
  type CallExpression,
} from 'typescript/ast';
import type {
  MemberConfiguration,
  WebComponentRecord,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {evidence} from './evidence.js';
import {candidate} from './builtins.js';
import {identity, nodeAt} from './nodes.js';
import type {Targets} from './targets.js';
import {conversion, type Conversion} from './conversion.js';

const reserved = new Set(
  'annotation-xml color-profile font-face font-face-src font-face-uri font-face-format font-face-name missing-glyph'.split(
    ' '
  )
);

function validTag(name: string) {
  return (
    !reserved.has(name) &&
    name.includes('-') &&
    /^[a-z][.0-9_a-z\-\u00b7\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u037d\u037f-\u1fff\u200c-\u200d\u203f-\u2040\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd\u{10000}-\u{effff}]*$/u.test(
      name
    )
  );
}

function range(node: Node) {
  return {start: node.getStart(), end: node.end};
}

export async function checkDeclarations(targets: Targets) {
  const {context} = targets;
  const source = await context.checks.source();
  if (!source || source.isDeclarationFile) return;
  const records = evidence(context.view).byFile.get(source.fileName) ?? [];

  for (const record of records) {
    if (!record.memberConfigurations?.length) continue;
    const declaration = nodeAt(source, record.declarationEvidence.range);
    if (
      !declaration ||
      (!isClassDeclaration(declaration) && !isClassExpression(declaration))
    )
      continue;
    const fields = new Map(
      declaration.members
        .filter(
          (item) =>
            isPropertyDeclaration(item) ||
            isGetAccessorDeclaration(item) ||
            isSetAccessorDeclaration(item)
        )
        .map((item) => [
          isIdentifier(item.name) ||
          isPrivateIdentifier(item.name) ||
          isStringLiteralLikeNode(item.name)
            ? item.name.text
            : undefined,
          item,
        ])
    );

    for (const config of record.memberConfigurations) {
      if (config.fileName !== source.fileName) continue;
      checkAttributeName(targets, config);
      const field = fields.get(config.memberName);
      if (!field?.name) continue;
      const privateField =
        isPrivateIdentifier(field.name) ||
        ('modifiers' in field &&
          Array.isArray(field.modifiers) &&
          field.modifiers.some(
            (item) =>
              item.kind === SyntaxKind.PrivateKeyword ||
              item.kind === SyntaxKind.ProtectedKeyword
          ));

      await checkConfiguration(
        targets,
        source,
        record,
        config,
        field.name,
        privateField
      );
    }
  }

  if (
    !context.enabled('no-invalid-tag-name') &&
    !context.enabled('no-missing-element-type-definition')
  )
    return;
  if (!source.text.includes('define') && !source.text.includes('@')) return;
  const calls: CallExpression[] = [];

  function visit(node: Node): void {
    if (
      isCallExpression(node) &&
      (isDecorator(node.parent) ||
        (isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'define'))
    )
      calls.push(node);
    node.forEachChild(visit);
  }

  visit(source);

  for (const call of calls) await checkRegistration(targets, source, call);
}

async function checkRegistration(
  targets: Targets,
  source: SourceFile,
  call: CallExpression
) {
  const {context} = targets;
  const {checker} = context.checks;
  const [tag, constructor] = call.arguments;
  if (!tag || !isStringLiteralLikeNode(tag)) return;
  let global = false;
  if (isDecorator(call.parent)) {
    const origin = await identity(checker, call.expression);
    if (
      origin?.symbol.name !== 'customElement' ||
      !origin.file.includes('/node_modules/@lit/reactive-element/')
    )
      return;
    global = true;
  } else if (isPropertyAccessExpression(call.expression) && constructor) {
    const receiver = call.expression.expression;
    const symbol = await checker.getSymbolAtLocation(receiver);
    const registry = await checker.resolveName(
      'customElements',
      SymbolFlags.Value
    );

    global = !!symbol && registry?.id === symbol.id;
    if (!global) {
      const type = await checker.getTypeAtLocation(receiver);
      const registryType = await targets.global('CustomElementRegistry');
      if (
        !registryType ||
        type.isErrorType() ||
        type.flags & TypeFlags.Any ||
        !(await checker.isTypeAssignableTo(type, registryType))
      )
        return;
    }
  } else return;
  if (!validTag(tag.text)) {
    candidate(context, 'no-invalid-tag-name', {
      range: range(tag),
      message: `Invalid custom element name '${tag.text}'.`,
    });

    return;
  }

  if (
    !global ||
    !context.enabled('no-missing-element-type-definition') ||
    !/\.[cm]?tsx?$/.test(source.fileName) ||
    targets.conflict(tag.text)
  )
    return;
  const map = await targets.global('HTMLElementTagNameMap');
  if (!map) return;
  const declared = await checker.getTypeOfPropertyOfType(map, tag.text);
  const instance = await targets.instance(tag.text);
  if (!instance || instance.isErrorType() || declared?.isErrorType()) return;
  if (!declared || !(await checker.isTypeAssignableTo(instance, declared)))
    candidate(context, 'no-missing-element-type-definition', {
      range: range(tag),
      message: `Declare '${tag.text}' in the global HTMLElementTagNameMap.`,
    });
}

function checkAttributeName(targets: Targets, config: MemberConfiguration) {
  const {attribute} = config;
  if (!('name' in attribute)) return;
  if (
    attribute.name &&
    !attribute.name.includes('\0') &&
    !/[\s"'>/=]/.test(attribute.name)
  )
    return;
  candidate(targets.context, 'no-invalid-attribute-name', {
    range:
      config.options.find((option) => option.name === 'attribute')?.range ??
      config.range,
    message: `Invalid attribute name '${attribute.name}'.`,
  });
}

async function checkConfiguration(
  targets: Targets,
  source: SourceFile,
  record: WebComponentRecord,
  config: MemberConfiguration,
  name: Node,
  hidden: boolean
) {
  const {context} = targets;
  const attribute = config.attribute;
  const option = (key: string) =>
    config.options.find((item) => item.name === key);
  if (context.enabled('no-property-visibility-mismatch')) {
    const state = option('state')?.value;
    let internal = state?.kind === 'literal' && state.value === true;
    if (config.origin === 'decorator' && !internal) {
      const decorator = nodeAt(source, config.range);
      const call =
        decorator && isDecorator(decorator) ? decorator.expression : decorator;
      if (call && isCallExpression(call))
        internal =
          (await identity(context.checks.checker, call.expression))?.symbol
            .name === 'state';
    }

    if (internal ? !hidden : hidden && 'name' in attribute)
      candidate(context, 'no-property-visibility-mismatch', {
        range: range(name),
        message: internal
          ? 'Internal state should be private or protected.'
          : 'A public reactive property should be visible.',
      });
  }

  if (
    !('name' in attribute) ||
    !context.enabled('no-incompatible-property-type')
  )
    return;
  const mode = await conversion(context.checks, config);
  if (!mode) return;
  const read = await context.registry.memberType(
    record.declarationEvidence.id,
    config.memberName,
    context.options
  );

  if (!read) return;
  const type = await context.checks.member(read.reference);
  if (await incompatible(type, mode, targets))
    candidate(context, 'no-incompatible-property-type', {
      range: option('type')?.range ?? range(name),
      message: `The ${mode} converter does not match '${config.memberName}'.`,
    });
}

async function incompatible(type: Type, mode: Conversion, targets: Targets) {
  const types = type.isUnionType() ? await type.getTypes() : [type];
  let known = false;

  for (const item of types) {
    if (item.flags & (TypeFlags.Null | TypeFlags.Undefined)) continue;
    if (
      item.isErrorType() ||
      item.flags & (TypeFlags.Any | TypeFlags.Unknown | TypeFlags.Never) ||
      item.isTypeParameter()
    )
      return false;
    const family =
      item.flags & (TypeFlags.String | TypeFlags.StringLiteral)
        ? 'String'
        : item.flags & (TypeFlags.Number | TypeFlags.NumberLiteral)
          ? 'Number'
          : item.flags & (TypeFlags.Boolean | TypeFlags.BooleanLiteral)
            ? 'Boolean'
            : (await targets.context.checks.checker.isArrayType(item))
              ? 'Array'
              : 'Object';
    if (mode === family) return false;
    known = true;
  }

  return known;
}
