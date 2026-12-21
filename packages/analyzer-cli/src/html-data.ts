import type {ReportDestination} from './output.js';
import {readFileSync} from 'node:fs';
import {dirname, isAbsolute, resolve} from 'node:path';
import type {HtmlAttribute, HtmlScope} from '@ts7-lit-analyzer/analyzer-core';
import {
  record,
  type Settings,
} from '@ts7-lit-analyzer/analyzer-core/project-settings';

function array(value: unknown, key: string): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(key + ' must be an array');
  return value;
}

function name(value: unknown, key: string) {
  if (typeof value !== 'string' || !value || /[\s"'<>/=]/.test(value))
    throw new Error(key + ' invalid name ' + String(value));
  return value;
}

function choices(raw: unknown) {
  const values = array(raw, 'values').map(
    (item) => record(item, 'values').name
  );
  if (
    !values.length ||
    !values.every((item): item is string => typeof item === 'string')
  )
    throw new Error('expected nonempty values with string names');
  return values;
}

function parseData(raw: unknown): HtmlScope[] {
  const data = record(raw, 'customHtmlData');
  if (data.version !== 1 && data.version !== 1.1)
    throw new Error('unsupported version ' + String(data.version));
  const sets = new Map<string, string[]>();
  for (const item of array(data.valueSets, 'valueSets')) {
    const set = record(item, 'valueSets');
    const key = name(set.name, 'valueSets');
    if (key === 'v' || sets.has(key))
      throw new Error('duplicate or reserved valueSet ' + key);
    sets.set(key, choices(set.values));
  }
  function attributes(items: unknown): HtmlAttribute[] {
    return array(items, 'attributes').map((item) => {
      const attr = record(item, 'attributes');
      const id = name(attr.name, 'attributes');
      if (attr.valueSet !== undefined) {
        const ref = name(attr.valueSet, 'valueSet');
        const values = ref === 'v' ? 'v' : sets.get(ref);
        if (!values || attr.values !== undefined)
          throw new Error('invalid valueSet ' + ref + ' for ' + id);
        return {name: id, values};
      }
      return attr.values === undefined
        ? {name: id}
        : {name: id, values: choices(attr.values)};
    });
  }
  return [
    {attributes: attributes(data.globalAttributes)},
    ...array(data.tags, 'tags').map((item) => {
      const tag = record(item, 'tags');
      return {
        tag: name(tag.name, 'tags'),
        attributes: attributes(tag.attributes),
      };
    }),
  ];
}

export function htmlData(
  settings: Settings,
  file: string,
  inputs: ReportDestination | undefined
) {
  const names = (key: string) =>
    array(settings[key], key).map((value) => name(value, key));
  const globalTags = names('globalTags');
  const external = names('externalHtmlTagNames');
  const scopes: HtmlScope[] = [
    {
      events: names('globalEvents'),
      attributes: names('globalAttributes').map((name) => ({name})),
    },
    ...(settings.globalTags === undefined ? external : globalTags).map(
      (tag) => ({tag})
    ),
  ];
  const raw = settings.customHtmlData;
  const data = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  for (const [index, item] of data.entries()) {
    try {
      let value: unknown = item;
      if (typeof item === 'string') {
        if (!item || (!isAbsolute(item) && /^[a-z][\w+.-]*:/i.test(item)))
          throw new Error('expected a local JSON path');
        const path = resolve(dirname(file), item);
        inputs?.protect(path);
        value = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
      }
      scopes.push(...parseData(value));
    } catch (error) {
      throw new Error(
        'customHtmlData[' +
          index +
          '] ' +
          (typeof item === 'string' ? item : 'inline') +
          ': ' +
          String(error),
        {cause: error}
      );
    }
  }
  return scopes;
}
