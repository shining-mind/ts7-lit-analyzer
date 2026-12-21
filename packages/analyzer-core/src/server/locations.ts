import {
  readProgramSource,
  documentedIdentifier,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {API, Program} from 'typescript/async';
import {
  getJSDocTags,
  isClassDeclaration,
  isGetAccessorDeclaration,
  isIdentifier,
  isStringLiteralLikeNode,
  isJSDoc,
  isMethodDeclaration,
  isPropertyDeclaration,
  isSetAccessorDeclaration,
  NodeFlags,
  SyntaxKind,
  type Node,
  type SourceFile,
} from 'typescript/ast';
import type {DefinitionSpans, MappedLocation} from './types.js';

interface NamedLocation extends DefinitionSpans {
  key: string;
  owner: string;
  declaration: string;
}

function index(source: SourceFile) {
  const positions = new Map<number, NamedLocation>();
  const documented = new Map<string, NamedLocation | undefined>();
  const owners = new Map<string, number>();
  const declarations = new Map<string, number>();

  function add(node: Node, owner: string, key: string, name: Node) {
    declarations.set(key, (declarations.get(key) ?? 0) + 1);
    if (isIdentifier(name)) {
      const start = name.getStart(source);
      positions.set(start, {
        key,
        owner,
        declaration: key,
        range: {start: node.getStart(source), end: node.end},
        identifierRange: {start, end: name.end},
      });
    }

    for (const tag of getJSDocTags(node)) {
      const identifierRange = documentedIdentifier(tag);
      if (identifierRange) {
        const label = source.text.slice(
          identifierRange.start,
          identifierRange.end
        );
        const location = {
          owner,
          declaration: key,
          key: JSON.stringify([key, tag.tagName.text.toLowerCase(), label]),
          range: {start: tag.getStart(source), end: tag.end},
          identifierRange,
        };
        positions.set(identifierRange.start, location);

        const comment = tag.parent;
        if (comment && isJSDoc(comment)) {
          const id = JSON.stringify([
            location.key,
            comment.getStart(source),
            comment.end,
          ]);
          documented.set(id, documented.has(id) ? undefined : location);
        }
      }
    }
  }

  for (const statement of source.statements) {
    if (!isClassDeclaration(statement) || !statement.name) {
      continue;
    }

    const owner = statement.name.text;
    owners.set(owner, (owners.get(owner) ?? 0) + 1);
    add(statement, owner, owner, statement.name);
    for (const member of statement.members) {
      if (
        !(
          isMethodDeclaration(member) ||
          isPropertyDeclaration(member) ||
          isSetAccessorDeclaration(member) ||
          isGetAccessorDeclaration(member)
        ) ||
        (!isIdentifier(member.name) && !isStringLiteralLikeNode(member.name))
      ) {
        continue;
      }

      const isStatic =
        member.modifiers?.some(
          (mod) => mod.kind === SyntaxKind.StaticKeyword
        ) ?? false;
      const key = JSON.stringify([
        owner,
        member.kind,
        isStatic,
        member.name.text,
      ]);
      add(member, owner, key, member.name);
    }
  }

  function unique(location: NamedLocation | undefined) {
    if (!location) {
      return;
    }
    const {owner, declaration} = location;
    if (owners.get(owner) === 1 && declarations.get(declaration) === 1) {
      return location;
    }
    return;
  }

  return {
    at: (offset: number) => unique(positions.get(offset)),
    inBlock: (key: string, start: number, end: number) =>
      unique(documented.get(JSON.stringify([key, start, end]))),
  };
}

export async function verifyLocations(
  client: API<true>,
  program: Program,
  fileName: string,
  text: string,
  locations: readonly MappedLocation[],
  signal?: AbortSignal
): Promise<(DefinitionSpans | undefined)[]> {
  signal?.throwIfAborted();
  const lease = await client.createSourceFile(fileName, text);
  try {
    signal?.throwIfAborted();
    if (lease.sourceFile.flags & NodeFlags.ThisNodeOrAnySubNodesHasError) {
      return locations.map(() => undefined);
    }

    const original = index(lease.sourceFile);
    const declarations = new Map<string, ReturnType<typeof index>>();
    const results: (DefinitionSpans | undefined)[] = [];
    for (const location of locations) {
      let lookup = declarations.get(location.fileName);
      if (!lookup) {
        const emitted = await readProgramSource(program, location.fileName);
        signal?.throwIfAborted();
        if (
          emitted?.isDeclarationFile &&
          !(emitted.flags & NodeFlags.ThisNodeOrAnySubNodesHasError)
        ) {
          lookup = index(emitted);
          declarations.set(location.fileName, lookup);
        }
      }

      const from = lookup?.at(location.identifierRange.start);
      const {documentation, originalOffset} = location;
      let to: NamedLocation | undefined;
      if (!documentation) {
        to = original.at(originalOffset);
      } else if (from) {
        const {generated, originalEnd} = documentation;
        if (
          lookup?.inBlock(from.key, generated.start, generated.end) === from
        ) {
          to = original.inBlock(from.key, originalOffset, originalEnd);
        }
      }

      if (
        from &&
        to &&
        from.key === to.key &&
        from.identifierRange.end === location.identifierRange.end &&
        from.range.start === location.range.start &&
        from.range.end === location.range.end
      ) {
        results.push({range: to.range, identifierRange: to.identifierRange});
      } else {
        results.push(undefined);
      }
    }

    return results;
  } finally {
    await lease.dispose();
  }
}
