import type {
  Attribute,
  ClassMember,
  CustomElementField,
} from 'custom-elements-manifest';

import type {AnalysisIssue, MemberConfiguration} from '../contracts.js';
import type {ConfigurationWrite} from './abstract.js';

type UnknownWrite = Extract<ConfigurationWrite, {kind: 'unknown'}>;

interface PropertyMap {
  entries: Map<string, MemberConfiguration>;
  unknown?: UnknownWrite;
}

/** A spread of the superclass map copies static entries only, in write order. */
function staticProperties(
  writes: readonly ConfigurationWrite[],
  inherited: PropertyMap
): PropertyMap {
  const result: PropertyMap = {entries: new Map()};
  for (const write of writes) {
    if (write.kind === 'map') {
      delete result.unknown;
      result.entries.clear();
    } else if (write.kind === 'unknown') {
      result.unknown = write;
      result.entries.clear();
    } else if (write.kind === 'inherit') {
      if (inherited.unknown) {
        result.unknown = inherited.unknown;
        result.entries.clear();
      }

      for (const [key, value] of inherited.entries)
        result.entries.set(key, value);
    } else if (write.configuration.origin === 'static') {
      result.entries.set(write.configuration.memberName, write.configuration);
    }
  }

  return result;
}

function reportUnknown({
  fileName,
  range,
}: Pick<UnknownWrite, 'fileName' | 'range'>): AnalysisIssue {
  return {
    code: 'unsupported-syntax',
    message:
      'The reactive attribute mapping cannot be determined from this configuration.',
    fileName,
    range,
  };
}

export function resolveConfigurations(
  layers: readonly ConfigurationWrite[][],
  publicMembers?: readonly ClassMember[]
) {
  const effective = new Map<string, MemberConfiguration>();
  let properties: PropertyMap = {entries: new Map()};
  let unknown: UnknownWrite | undefined;
  for (const writes of layers) {
    for (const write of writes) {
      if (write.kind === 'member' && write.configuration.origin !== 'static') {
        effective.set(write.configuration.memberName, write.configuration);
      }
    }

    if (
      writes.some(
        (write) =>
          write.kind !== 'member' || write.configuration.origin === 'static'
      )
    ) {
      properties = staticProperties(writes, properties);
      if (properties.unknown) {
        unknown = properties.unknown;
        effective.clear();
      }

      for (const [key, value] of properties.entries) effective.set(key, value);
    }
  }

  const issues: AnalysisIssue[] = [];
  // An unknown map clears effective. Only fields without a later write still
  // depend on it. A named unresolved override supplies its own issue below.
  if (
    unknown &&
    (!publicMembers?.length ||
      publicMembers.some(
        (member) => member.kind === 'field' && !effective.has(member.name)
      ))
  ) {
    issues.push(reportUnknown(unknown));
  }

  const members: CustomElementField[] = [];
  const attributes: Attribute[] = [];
  for (const {memberName, attribute, options, fileName} of effective.values()) {
    const field: CustomElementField = {kind: 'field', name: memberName};
    const reflect = options.find((option) => option.name === 'reflect')?.value;
    if (reflect?.kind === 'literal' && reflect.value === true)
      field.reflects = true;
    if ('name' in attribute) {
      field.attribute = attribute.name;
      attributes.push({name: attribute.name, fieldName: memberName});
    } else if (attribute.kind === 'unresolved') {
      issues.push(reportUnknown({fileName, range: attribute.range}));
    }

    members.push(field);
  }

  return {
    members,
    attributes,
    issues,
    configurations: [...effective.values()],
    uncertainMap: unknown,
  };
}
