import type {Parameter, Reference} from 'custom-elements-manifest';
import {
  ModifierFlags,
  SymbolFlags,
  TypeFlags,
  type Checker,
  type Signature,
  type Symbol,
  type Type,
} from 'typescript/async';
import {
  getJSDocTags,
  isIdentifier,
  SyntaxKind,
  type Declaration,
  type ModifiersBase,
  type Node,
  type ParameterDeclaration,
} from 'typescript/ast';

import {mapInBatches} from '../batches.js';
import type {AnalysisIssue, DeclarationEvidence} from '../contracts.js';

export {selectDeclaration} from './declaration.js';

export function createDeclarationEvidence(
  declaration: Node,
  qualifiedName: string,
  exportName?: string
): DeclarationEvidence {
  const fileName = declaration.getSourceFile().fileName;
  const name = (declaration as Node & {name?: Node}).name;
  return {
    id: `${fileName}#${qualifiedName}`,
    fileName,
    range: {start: declaration.getStart(), end: declaration.end},
    ...(name && isIdentifier(name)
      ? {identifierRange: {start: name.getStart(), end: name.end}}
      : {}),
    ...(exportName ? {exportName} : {}),
  };
}

export function getInheritedFrom(
  declaration: Declaration,
  ownerId: string
): Reference | undefined {
  let current = declaration.parent;
  while (current && current.kind !== SyntaxKind.SourceFile) {
    if (current.kind === SyntaxKind.ClassDeclaration) {
      const name = (current as Declaration & {name?: {text: string}}).name
        ?.text;
      return name && `${current.getSourceFile().fileName}#${name}` !== ownerId
        ? {name}
        : undefined;
    }
    current = current.parent;
  }
  return undefined;
}

export function isMethod(symbol: Symbol, declaration: Declaration): boolean {
  return Boolean(
    symbol.flags & SymbolFlags.Method ||
    declaration.kind === SyntaxKind.MethodDeclaration ||
    declaration.kind === SyntaxKind.MethodSignature
  );
}

export function isPrivateOrProtected(declaration: Declaration): boolean {
  const modifierFlags =
    (declaration as Declaration & Partial<ModifiersBase>).modifierFlags ?? 0;
  return Boolean(
    modifierFlags & (ModifierFlags.Private | ModifierFlags.Protected)
  );
}

export function getTypeIssues(
  memberName: string,
  type: Type,
  evidence: DeclarationEvidence,
  declaration: Node
): AnalysisIssue[] {
  if (type.isErrorType()) {
    return [
      {
        code: 'semantic-error-type',
        message: `The checker could not resolve the type of ${memberName}.`,
        fileName: evidence.fileName,
        range: evidence.range,
      },
    ];
  }
  if (type.flags & TypeFlags.Any && !hasExplicitTypeAnnotation(declaration)) {
    return [
      {
        code: 'implicit-any-type',
        message: `The type of ${memberName} is implicitly any.`,
        fileName: evidence.fileName,
        range: evidence.range,
      },
    ];
  }
  return [];
}

// An unaliased primitive has the same spelling at every declaration.
// Ask the checker once per native type. All contextual types retain their
// original enclosing declaration, and handles are still stored per origin.
const primitiveText = new WeakMap<Checker, WeakMap<Type, Promise<string>>>();

export async function displayType(
  checker: Checker,
  type: Type,
  declaration: Node
): Promise<string> {
  if (
    !type.isIntrinsicType() ||
    type.isErrorType() ||
    (await type.getAliasSymbol())
  )
    return checker.typeToString(type, declaration);
  let cache = primitiveText.get(checker);
  if (!cache) {
    cache = new WeakMap();
    primitiveText.set(checker, cache);
  }
  const cached = cache.get(type);
  if (cached) return cached;
  const pending = checker.typeToString(type, declaration);
  cache.set(type, pending);
  pending.catch(() => cache.delete(type));
  return pending;
}

const parameterBatchSize = 8;

export async function collectParameters(
  checker: Checker,
  signature: Signature,
  location: Node,
  issues: AnalysisIssue[],
  materializeTypes: boolean
): Promise<Parameter[]> {
  const symbols = await signature.getParameters();
  const collected = await mapInBatches(
    symbols,
    parameterBatchSize,
    async (symbol, index) => {
      const declaration =
        (await symbol.valueDeclaration?.resolve()) ?? location;
      const type = await checker.getTypeOfSymbolAtLocation(symbol, declaration);
      const parameterDeclaration = declaration as ParameterDeclaration;
      const parameter: Parameter = {
        name: symbol.name,
        optional: Boolean(
          parameterDeclaration.questionToken || parameterDeclaration.initializer
        ),
        rest: signature.hasRestParameter && index === symbols.length - 1,
      };

      if (materializeTypes) {
        parameter.type = {
          text: await displayType(checker, type, declaration),
        };
      }

      return {
        parameter,
        issues: getTypeIssues(
          symbol.name,
          type,
          createDeclarationEvidence(declaration, symbol.name),
          declaration
        ),
      };
    }
  );

  const parameters: Parameter[] = [];
  for (const result of collected) {
    parameters.push(result.parameter);
    issues.push(...result.issues);
  }

  return parameters;
}

function hasExplicitTypeAnnotation(declaration: Node): boolean {
  if ((declaration as Node & {type?: Node}).type) return true;
  return getJSDocTags(declaration).some((tag) => {
    if (
      !['type', 'returns', 'return'].includes(tag.tagName.text.toLowerCase())
    ) {
      return false;
    }
    const value = declaration
      .getSourceFile()
      .text.slice(tag.tagName.end, tag.end)
      .trim();
    return /^\{\s*(?:any|\*)\s*\}/.test(value);
  });
}

/** Inherited members can share a declaration and a type across unrelated owners. */
export function memberOrigin(
  ownerId: string,
  name: string,
  role: 'read' | 'write' | 'signature'
): string {
  return JSON.stringify([ownerId, name, role]);
}
