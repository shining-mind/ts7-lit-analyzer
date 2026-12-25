import {TypeFlags, SymbolFlags, type Type} from 'typescript/async';
import {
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
import {sourceCalls} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {declarationsIn} from './evidence.js';
import {identity, nodeAt} from './nodes.js';
import type {Targets} from './targets.js';

const reserved = new Set(
  'annotation-xml color-profile font-face font-face-src font-face-uri font-face-format font-face-name missing-glyph'.split(
    ' '
  )
);

export function validTag(name: string) {
  return (
    !reserved.has(name) &&
    name.includes('-') &&
    /^[a-z][.0-9_a-z\-\u00b7\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u037d\u037f-\u1fff\u200c-\u200d\u203f-\u2040\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd\u{10000}-\u{effff}]*$/u.test(
      name
    )
  );
}

export interface Configuration {
  source: SourceFile;
  record: WebComponentRecord;
  config: MemberConfiguration;
  field: {name: Node; hidden: boolean} | undefined;
}

export interface Registration {
  tag: string;
  range: {start: number; end: number};
  global: boolean;
}

export function isGlobalTypeRegistration(
  {tag, global}: Registration,
  fileName: string
) {
  return global && /\.[cm]?tsx?$/.test(fileName) && validTag(tag);
}

// A lazy registration can be checked before member enrichment.
export async function hasLocalTypeParameters(instance: Type) {
  return (
    instance.isClassOrInterface() &&
    (await instance.getLocalTypeParameters()).length > 0
  );
}

export function* configurations(
  targets: Targets,
  source: SourceFile
): Generator<Configuration> {
  const records = declarationsIn(targets.context.view, source.fileName);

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
      const field = fields.get(config.memberName);
      if (!field?.name) {
        yield {source, record, config, field: undefined};
        continue;
      }

      const privateField =
        isPrivateIdentifier(field.name) ||
        ('modifiers' in field &&
          Array.isArray(field.modifiers) &&
          field.modifiers.some(
            (item) =>
              item.kind === SyntaxKind.PrivateKeyword ||
              item.kind === SyntaxKind.ProtectedKeyword
          ));

      yield {
        source,
        record,
        config,
        field: {name: field.name, hidden: privateField},
      };
    }
  }
}

export async function* registrations(
  targets: Targets,
  source: SourceFile
): AsyncGenerator<Registration> {
  if (!source.text.includes('define') && !source.text.includes('@')) return;
  for (const call of sourceCalls(source)) {
    if (
      !isDecorator(call.parent) &&
      !(
        isPropertyAccessExpression(call.expression) &&
        call.expression.name.text === 'define'
      )
    )
      continue;
    const registration = await resolveRegistration(targets, call);
    if (registration) yield registration;
  }
}

async function resolveRegistration(targets: Targets, call: CallExpression) {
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

  return {
    tag: tag.text,
    range: {start: tag.getStart(), end: tag.end},
    global,
  };
}
