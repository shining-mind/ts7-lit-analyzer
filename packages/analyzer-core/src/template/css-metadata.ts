import {
  AnalysisCapability,
  type WebComponentRecord,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import type {SourceRange} from '../contracts.js';
import {capabilityStatus, type RegistryView} from '../registry.js';
import {evidence} from './semantics/evidence.js';
import {includesOffset, type CssSelectors} from './css-selectors.js';

export function cssComponent(view: RegistryView, tag: string) {
  return evidence(view).conflicts.has(tag) ? undefined : view.byTagName(tag);
}

export function cssComponentIds(
  view: RegistryView,
  selectors: CssSelectors,
  partsOnly = false
) {
  const tags = partsOnly
    ? selectors.parts.map(({tag}) => tag)
    : [
        ...selectors.parts.map(({tag}) => tag),
        ...selectors.tags
          .map(({name}) => name)
          .filter((name) => name.includes('-')),
      ];
  const ids = new Set<string>();
  for (const tag of tags) {
    const record = cssComponent(view, tag);
    if (
      record &&
      capabilityStatus(record, AnalysisCapability.css) === 'not-collected'
    ) {
      ids.add(record.declarationEvidence.id);
    }
  }
  return [...ids];
}

export interface StylesheetPartResult {
  completions: readonly {
    name: string;
    range: SourceRange;
    description?: string;
  }[];
  findings: readonly {message: string; range: SourceRange}[];
}

export function cssParts(
  selectors: CssSelectors,
  view: RegistryView,
  offset?: number
): StylesheetPartResult {
  const completions: StylesheetPartResult['completions'][number][] = [];
  const findings: StylesheetPartResult['findings'][number][] = [];
  for (const part of selectors.parts) {
    const owner = cssComponent(view, part.tag);
    const names = owner?.declaration.cssParts;
    if (!names?.length) continue;

    if (offset !== undefined) {
      if (!includesOffset(part.range, offset)) continue;
      const active = part.names.find(({range}) =>
        includesOffset(range, offset)
      );
      for (const item of names) {
        if (
          part.names.some((name) => name !== active && name.name === item.name)
        )
          continue;
        if (
          !active ||
          item.name.startsWith(
            active.name.slice(0, offset - active.range.start)
          )
        ) {
          completions.push({
            ...item,
            range: active?.range ?? {start: offset, end: offset},
          });
        }
      }
    } else if (
      part.closed &&
      owner &&
      capabilityStatus(owner, AnalysisCapability.css) === 'complete'
    ) {
      for (const item of part.names) {
        if (!names.some(({name}) => name === item.name)) {
          findings.push({
            range: item.range,
            message: `Part '${item.name}' is not documented for '${part.tag}'.`,
          });
        }
      }
    }
  }
  return {completions, findings};
}

export function componentTags(view: RegistryView) {
  const records = new Map<string, WebComponentRecord>();
  const {conflicts} = evidence(view);
  for (const component of view.components()) {
    const tags = [
      component.declaration.tagName,
      ...component.registrations.map(({tagName}) => tagName),
    ];
    for (const tag of tags) {
      if (tag && !conflicts.has(tag) && view.byTagName(tag) === component)
        records.set(tag, component);
    }
  }
  return records;
}

function record(input: unknown): input is Record<string, unknown> {
  return typeof input === 'object' && input !== null;
}

function* manifestProperties(text: string) {
  let manifest: unknown;
  try {
    manifest = JSON.parse(text);
  } catch {
    return;
  }
  if (
    !record(manifest) ||
    manifest.schemaVersion !== '1.0.0' ||
    !Array.isArray(manifest.modules)
  )
    return;
  for (const module of manifest.modules) {
    if (!record(module) || !Array.isArray(module.declarations)) continue;
    for (const declaration of module.declarations) {
      if (
        !record(declaration) ||
        declaration.kind !== 'class' ||
        !Array.isArray(declaration.cssProperties)
      )
        continue;
      for (const property of declaration.cssProperties) {
        if (
          record(property) &&
          typeof property.name === 'string' &&
          /^--[\w-]+$/.test(property.name)
        ) {
          yield {
            name: property.name,
            ...(typeof property.description === 'string' && {
              description: property.description,
            }),
          };
        }
      }
    }
  }
}

/** A read-only query. Never admit a project or enrich a receiver for var(). */
export function stylesheetVariables(
  variable: {range: SourceRange; prefix: string},
  view?: RegistryView,
  manifest?: string
): StylesheetPartResult['completions'] {
  const items = new Map<string, StylesheetPartResult['completions'][number]>();
  const add = ({name, description}: {name: string; description?: string}) => {
    if (!items.has(name) && name.startsWith(variable.prefix)) {
      items.set(name, {
        name,
        range: variable.range,
        ...(description && {description}),
      });
    }
  };
  if (view) {
    for (const component of new Set(componentTags(view).values())) {
      for (const property of component.declaration.cssProperties ?? [])
        add(property);
    }
  }
  if (manifest) {
    for (const property of manifestProperties(manifest)) add(property);
  }
  return [...items.values()];
}
