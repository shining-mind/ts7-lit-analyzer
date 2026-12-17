import {
  isArrowFunction,
  isComputedPropertyName,
  isFunctionExpression,
  isIdentifier,
  isMethodDeclaration,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isStringLiteralLikeNode,
  SyntaxKind,
  type Node,
} from 'typescript/ast';

import type {MemberConfiguration, MemberOptionEvidence} from '../contracts.js';
import {sourceRange, type MutableFragment} from './abstract.js';

const optionNames = ['attribute', 'state', 'reflect', 'type', 'converter'];

export function literalKey(node: Node): string | undefined {
  if (isIdentifier(node) || isStringLiteralLikeNode(node)) return node.text;
  if (
    isComputedPropertyName(node) &&
    isStringLiteralLikeNode(node.expression)
  ) {
    return node.expression.text;
  }
  return undefined;
}

function referenceName(node: Node): string | undefined {
  const parts: string[] = [];
  while (isPropertyAccessExpression(node) && isIdentifier(node.name)) {
    parts.unshift(node.name.text);
    node = node.expression;
  }

  return isIdentifier(node) ? [node.text, ...parts].join('.') : undefined;
}

function describe(name: string, node: Node): MemberOptionEvidence['value'] {
  if (
    node.kind === SyntaxKind.TrueKeyword ||
    node.kind === SyntaxKind.FalseKeyword
  ) {
    return {kind: 'literal', value: node.kind === SyntaxKind.TrueKeyword};
  }
  if (isStringLiteralLikeNode(node)) return {kind: 'literal', value: node.text};
  if (name !== 'type' && name !== 'converter') return {kind: 'unresolved'};
  if (
    isArrowFunction(node) ||
    isFunctionExpression(node) ||
    isMethodDeclaration(node)
  ) {
    return {kind: 'function'};
  }

  if (isObjectLiteralExpression(node)) {
    const keys = new Set<string>();
    let incomplete = false;
    for (const property of node.properties) {
      const key = isSpreadAssignment(property)
        ? undefined
        : literalKey(property.name);
      if (key === undefined) incomplete = true;
      else if (key === 'fromAttribute' || key === 'toAttribute') keys.add(key);
    }

    return {kind: 'object', keys: [...keys], incomplete};
  }

  const reference = referenceName(node);
  return reference
    ? {kind: 'reference', name: reference}
    : {kind: 'unresolved'};
}

export interface OptionReference {
  node: Node;
  option: MemberOptionEvidence;
}

function readOptions(node: Node | undefined, references?: OptionReference[]) {
  const options = new Map<string, MemberOptionEvidence>();
  function invalidate(target: Node) {
    const range = sourceRange(target);
    for (const name of optionNames) {
      options.set(name, {name, range, value: {kind: 'unresolved'}});
    }
  }

  if (!node) return options;
  if (!isObjectLiteralExpression(node)) {
    invalidate(node);
    return options;
  }

  for (const property of node.properties) {
    const name = isSpreadAssignment(property)
      ? undefined
      : literalKey(property.name);
    if (name === undefined) {
      invalidate(isSpreadAssignment(property) ? property : property.name);
    } else if (optionNames.includes(name)) {
      const value = isPropertyAssignment(property)
        ? property.initializer
        : isShorthandPropertyAssignment(property)
          ? property.name
          : property;
      const option = {
        name,
        range: sourceRange(value),
        value: describe(name, value),
      };

      options.set(name, option);
      if (references && option.value.kind === 'reference') {
        references.push({node: value, option});
      }
    }
  }

  return options;
}

function attributeMapping(
  memberName: string,
  stateDecorator: boolean,
  options: ReadonlyMap<string, MemberOptionEvidence>
): MemberConfiguration['attribute'] {
  const state = options.get('state');
  const attribute = options.get('attribute');
  if (
    stateDecorator ||
    (state?.value.kind === 'literal' && state.value.value === true) ||
    (attribute?.value.kind === 'literal' && attribute.value.value === false)
  ) {
    return {kind: 'disabled'};
  }

  if (
    state &&
    (state.value.kind !== 'literal' || state.value.value !== false)
  ) {
    return {kind: 'unresolved', range: state.range};
  }
  if (
    !attribute ||
    (attribute.value.kind === 'literal' && attribute.value.value === true)
  ) {
    return {kind: 'default', name: memberName.toLowerCase()};
  }
  if (
    attribute.value.kind === 'literal' &&
    typeof attribute.value.value === 'string'
  ) {
    return {kind: 'explicit', name: attribute.value.value};
  }

  return {kind: 'unresolved', range: attribute.range};
}

export function addReactiveProperty(
  fragment: MutableFragment,
  memberName: string,
  node: Node | undefined,
  evidence: Node,
  origin: MemberConfiguration['origin'],
  references?: OptionReference[],
  stateDecorator = false
): void {
  const options = readOptions(node, references);
  const attribute = attributeMapping(memberName, stateDecorator, options);
  const fileName = evidence.getSourceFile().fileName;
  const range = sourceRange(evidence);
  const configuration: MemberConfiguration = {
    strategy: 'lit',
    origin,
    fileName,
    range,
    memberName,
    attribute,
    options: [...options.values()],
  };
  if (references) {
    configuration.supplemental = true;
  }

  (fragment.configurationWrites ??= []).push({kind: 'member', configuration});
  fragment.evidence.push({
    strategy: 'lit',
    fileName,
    range,
    memberName,
    kind:
      origin === 'static'
        ? 'static-reactive-properties'
        : origin === 'decorator'
          ? 'reactive-decorator'
          : 'compiled-decorator',
    ...('name' in attribute ? {attributeName: attribute.name} : {}),
  });
}
