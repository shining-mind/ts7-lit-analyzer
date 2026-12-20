import {documentedIdentifier} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {API, Program} from 'typescript/async';
import {
  getJSDocTags,
  isClassDeclaration,
  isGetAccessorDeclaration,
  isIdentifier,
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
  const owners = new Map<string, number>();
  const declarations = new Map<string, number>();

  function add(node: Node, owner: string, key: string, name: Node) {
    declarations.set(key, (declarations.get(key) ?? 0) + 1);
    const start = name.getStart(source);
    positions.set(start, {
      key,
      owner,
      declaration: key,
      range: {start: node.getStart(source), end: node.end},
      identifierRange: {start, end: name.end},
    });

    for (const tag of getJSDocTags(node)) {
      const identifierRange = documentedIdentifier(tag);
      if (identifierRange) {
        const label = source.text.slice(
          identifierRange.start,
          identifierRange.end
        );
        positions.set(identifierRange.start, {
          owner,
          declaration: key,
          key: JSON.stringify([key, tag.tagName.text.toLowerCase(), label]),
          range: {start: tag.getStart(source), end: tag.end},
          identifierRange,
        });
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
        !isIdentifier(member.name)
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

  return (offset: number) => {
    const location = positions.get(offset);
    if (!location) {
      return;
    }
    const {owner, declaration} = location;
    if (owners.get(owner) === 1 && declarations.get(declaration) === 1) {
      return location;
    }
    return;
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
        const emitted = await program.getSourceFile(location.fileName);
        signal?.throwIfAborted();
        if (emitted?.isDeclarationFile) {
          lookup = index(emitted);
          declarations.set(location.fileName, lookup);
        }
      }

      const from = lookup?.(location.identifierRange.start);
      const to = original(location.originalOffset);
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
