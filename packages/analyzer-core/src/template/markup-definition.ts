import type {
  DeclarationEvidence,
  DocumentationEvidence,
  EventDispatchEvidence,
  WebComponentRecord,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {
  isInterfaceDeclaration,
  isClassDeclaration,
  isPropertySignatureDeclaration,
  isPropertyDeclaration,
  isGetAccessorDeclaration,
  isSetAccessorDeclaration,
  isIdentifier,
} from 'typescript/ast';
import type {SourceRange} from '../contracts.js';
import {memberDeclaration, resolveAttribute} from '../registry.js';
import type {MarkupPosition} from './markup-position.js';
import type {SemanticInput} from './semantics/context.js';
import {Targets} from './semantics/targets.js';

export type MarkupDefinitionTarget =
  | DeclarationEvidence
  | DocumentationEvidence
  | EventDispatchEvidence
  | NativeDefinitionTarget;

interface NativeDefinitionTarget {
  kind: 'stylesheet' | 'svg';
  fileName: string;
  range: SourceRange;
  identifierRange: SourceRange;
}

export interface MarkupDefinition {
  originRange: SourceRange;
  target: MarkupDefinitionTarget;
  additionalTargets?: readonly MarkupDefinitionTarget[];
}

function nearest(
  originRange: SourceRange,
  candidates: readonly (DocumentationEvidence | EventDispatchEvidence)[]
): MarkupDefinition | undefined {
  let depth = Infinity;
  const matches = new Map<string, MarkupDefinitionTarget>();
  for (const candidate of candidates) {
    const {identifierRange, fileName, inheritanceDepth = 0} = candidate;
    if (!identifierRange || inheritanceDepth > depth) {
      continue;
    }
    if (inheritanceDepth < depth) {
      matches.clear();
      depth = inheritanceDepth;
    }
    matches.set(
      JSON.stringify([fileName, identifierRange.start, identifierRange.end]),
      candidate
    );
  }
  const [target, ...additionalTargets] = matches.values();
  if (!target) {
    return;
  }
  return {
    originRange,
    target,
    ...(additionalTargets.length && {additionalTargets}),
  };
}

export function documented(
  component: WebComponentRecord,
  range: SourceRange,
  name: string,
  ...tags: string[]
) {
  const candidates = component.documentationEvidence?.filter((item) => {
    if (!tags.includes(item.tagName)) {
      return false;
    }
    if (item.tagName === 'attr' || item.tagName === 'attribute') {
      if (
        item.memberName &&
        component.bindingEvidence?.some(
          (fact) =>
            fact.memberName === item.memberName &&
            (fact.source === 'implementation' ||
              (fact.status === 'unverified' &&
                !component.declaration.attributes?.some(
                  (a) => a.fieldName === item.memberName && a.name === item.name
                ))) &&
            (fact.status !== 'confirmed' || fact.name !== item.name)
        )
      ) {
        return false;
      }
      return item.name?.toLowerCase() === name.toLowerCase();
    }
    if (
      (item.tagName === 'tag' || item.tagName === 'tagname') &&
      item.inheritanceDepth
    ) {
      return false;
    }
    return item.name === name;
  });
  return candidates?.length ? nearest(range, candidates) : undefined;
}

const svgReflections = new Map([
  ['tabindex', 'tabIndex'],
  ['xlink:href', 'href'],
  ['class', 'className'],
]);

async function svgDefinition(
  position: MarkupPosition,
  targets: Targets
): Promise<MarkupDefinition | undefined> {
  const {tagName, modifier, range, name, kind} = position;
  const instance = await targets.instance(tagName);
  if (!instance || instance.isErrorType() || modifier === '@') {
    return;
  }

  if (
    kind === 'binding' &&
    modifier !== '.' &&
    (await targets.attribute(tagName, name)).kind !== 'known'
  ) {
    return;
  }

  const symbol =
    kind === 'tag'
      ? await instance.getSymbol()
      : await instance.getProperty(
          modifier === '.' ? name : (svgReflections.get(name) ?? name)
        );
  for (const handle of symbol?.declarations ?? []) {
    const node = await handle.resolve();
    if (
      !node ||
      !(
        isInterfaceDeclaration(node) ||
        isClassDeclaration(node) ||
        isPropertySignatureDeclaration(node) ||
        isPropertyDeclaration(node) ||
        isGetAccessorDeclaration(node) ||
        isSetAccessorDeclaration(node)
      ) ||
      !node.name ||
      !isIdentifier(node.name)
    ) {
      continue;
    }

    return {
      originRange: range,
      target: {
        kind: 'svg',
        fileName: node.getSourceFile().fileName,
        range: {start: node.getStart(), end: node.end},
        identifierRange: {start: node.name.getStart(), end: node.name.end},
      },
    };
  }

  return;
}

export async function markupDefinition(
  position: MarkupPosition,
  input: SemanticInput
): Promise<MarkupDefinition | undefined> {
  const {tagName, modifier, name, range, parent} = position;
  const targets = new Targets(input);
  if (position.kind === 'value') {
    const owner = parent && targets.component(parent);
    const binding = position.document.bindings.find(
      (item) =>
        item.shape === 'static' &&
        item.valueRange?.start === range.start &&
        item.valueRange.end === range.end
    );
    const slot = binding?.strings?.[0];
    if (owner && slot) {
      return documented(owner, range, slot, 'slot');
    }
    return;
  }

  if (position.namespace === 'svg') {
    return svgDefinition(position, targets.forNamespace('svg'));
  }

  const component = targets.component(tagName);
  if (!component) {
    return;
  }
  if (position.kind === 'tag') {
    const target = component.declarationEvidence;
    return target.identifierRange
      ? {originRange: range, target}
      : documented(component, range, tagName, 'tag', 'tagname');
  }
  if (modifier === '@') {
    const event = documented(component, range, name, 'fires', 'event');
    if (event) {
      return event;
    }
    return nearest(
      range,
      component.eventDispatches?.filter((item) => item.name === name) ?? []
    );
  }

  const field =
    modifier === '.'
      ? name
      : (
          resolveAttribute(component, name) ??
          resolveAttribute(component, name.toLowerCase())
        )?.attribute.fieldName;
  const target = field && memberDeclaration(component, field);
  if (target && target.identifierRange) {
    return {originRange: range, target};
  }
  return modifier === '.'
    ? documented(component, range, name, 'prop', 'property')
    : documented(component, range, name, 'attr', 'attribute');
}
