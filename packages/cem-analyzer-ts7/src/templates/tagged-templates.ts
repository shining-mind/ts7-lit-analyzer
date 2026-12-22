import {readProgramSource} from '../work.js';
import {
  SymbolFlags,
  type Checker,
  type Program,
  type ProjectId,
  type Symbol,
} from 'typescript/async';
import {
  SyntaxKind,
  TokenFlags,
  type Expression,
  type Node,
  type NoSubstitutionTemplateLiteral,
  type SourceFile,
  type TaggedTemplateExpression as TaggedTemplateNode,
  type TemplateHead,
  type TemplateMiddle,
  type TemplateTail,
} from 'typescript/ast';

import type {
  ProjectIdentity,
  SourceRange,
  TaggedTemplateRecord,
  TaggedTemplateSegment,
} from '../contracts.js';
import {packageIdentityFromPath} from '../discovery/discovery.js';
import {
  createDeclarationEvidence,
  selectDeclaration,
} from '../semantics/collection.js';

export interface TaggedTemplateExtractionOptions {
  program: Program<ProjectId>;
  project: ProjectIdentity;
  snapshotId: string;
  fileName: string;
  registerExpressionNode?(range: SourceRange, node: Expression): void;
  /** Reuse startup extraction when discovery later admits this exact Program. */
  retainForDiscovery?: boolean;
}

type TemplatePart =
  NoSubstitutionTemplateLiteral | TemplateHead | TemplateMiddle | TemplateTail;

interface PreparedExtraction {
  records: TaggedTemplateRecord[];
  expressions: [SourceRange, Expression][];
}

const prepared = new WeakMap<
  Program,
  Map<string, Promise<PreparedExtraction>>
>();

/** Retire startup-only nodes when their consumer or lease is discarded. */
export function forgetTaggedTemplateExtraction(
  program: Program,
  fileName: string
) {
  prepared.get(program)?.delete(fileName);
}

export async function extractTaggedTemplates(
  options: TaggedTemplateExtractionOptions
): Promise<TaggedTemplateRecord[]> {
  let sources = prepared.get(options.program);
  if (!sources && options.retainForDiscovery)
    prepared.set(options.program, (sources = new Map()));
  let pending = sources?.get(options.fileName);
  if (!pending && sources && options.retainForDiscovery) {
    const expressions: PreparedExtraction['expressions'] = [];
    pending = extract({
      ...options,
      registerExpressionNode: (range, node) => expressions.push([range, node]),
    }).then((records) => ({records, expressions}));
    sources.set(options.fileName, pending);
    void pending.catch(() => {
      if (sources.get(options.fileName) === pending)
        sources.delete(options.fileName);
    });
  }
  if (!pending) return extract(options);
  try {
    const {records, expressions} = await pending;
    for (const [range, node] of expressions)
      options.registerExpressionNode?.(range, node);
    return records.map((record) => ({
      ...record,
      projectId: options.project.id,
      snapshotId: options.snapshotId,
    }));
  } finally {
    if (
      !options.retainForDiscovery &&
      sources?.get(options.fileName) === pending
    )
      sources.delete(options.fileName);
  }
}

async function extract(
  options: TaggedTemplateExtractionOptions
): Promise<TaggedTemplateRecord[]> {
  const sourceFile = await readProgramSource(options.program, options.fileName);
  if (!sourceFile) return [];

  const checker = options.program.getProject().checker;
  const nodes = findTaggedTemplates(sourceFile);
  const symbols = await checker.getSymbolAtLocation(
    nodes.map((node) => node.tag)
  );
  const records: TaggedTemplateRecord[] = [];
  const tagResolutions = new Map<Symbol, ReturnType<typeof resolveTag>>();

  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index]!;
    const symbol = symbols[index];
    records.push(
      await createRecord(
        options,
        checker,
        sourceFile,
        node,
        node.tag,
        symbol,
        tagResolutions
      )
    );
  }

  return records;
}

function findTaggedTemplates(sourceFile: SourceFile): TaggedTemplateNode[] {
  const result: TaggedTemplateNode[] = [];

  function visit(node: Node): void {
    if (node.kind === SyntaxKind.TaggedTemplateExpression) {
      result.push(node as TaggedTemplateNode);
    }
    node.forEachChild(visit);
  }

  visit(sourceFile);
  return result;
}

async function createRecord(
  options: TaggedTemplateExtractionOptions,
  checker: Checker,
  sourceFile: SourceFile,
  node: TaggedTemplateNode,
  tag: Expression,
  symbol: Symbol | undefined,
  tagResolutions: Map<Symbol, ReturnType<typeof resolveTag>>
): Promise<TaggedTemplateRecord> {
  let resolution = symbol ? tagResolutions.get(symbol) : undefined;
  if (!resolution) {
    resolution = resolveTag(checker, symbol);
    if (symbol) {
      tagResolutions.set(symbol, resolution);
    }
  }
  const resolved = await resolution;
  const {parts, staticSegments} = extractSegments(node);
  const expressions =
    node.template.kind === SyntaxKind.TemplateExpression
      ? [...node.template.templateSpans].map((span, index) => {
          const range = {
            start: span.expression.getStart(),
            end: span.expression.end,
          };
          options.registerExpressionNode?.(range, span.expression);
          return {
            range,
            interpolationRange: {
              start: parts[index]!.end - 2,
              end: parts[index + 1]!.getStart() + 1,
            },
          };
        })
      : [];

  return {
    projectId: options.project.id,
    snapshotId: options.snapshotId,
    fileName: sourceFile.fileName,
    range: {start: node.getStart(), end: node.end},
    tag: {
      range: {start: tag.getStart(), end: tag.end},
      text: tag.getText(),
      ...(resolved.declaration ? {declaration: resolved.declaration} : {}),
      ...(resolved.unresolvedAlias ? {unresolvedAlias: true} : {}),
    },
    staticSegments,
    expressions,
  };
}

async function resolveTag(checker: Checker, symbol: Symbol | undefined) {
  let current = symbol;
  let unresolvedAlias = false;
  const visited = new Set<Symbol>();

  while (
    current &&
    current.flags & SymbolFlags.Alias &&
    !visited.has(current)
  ) {
    visited.add(current);
    const aliased = await checker.getImmediateAliasedSymbol(current);
    if (!aliased) {
      unresolvedAlias = true;
      break;
    }
    current = aliased;
  }

  if (unresolvedAlias) return {unresolvedAlias};
  if (current && (await checker.isUnknownSymbol(current))) {
    return {unresolvedAlias: true};
  }

  const declaration = current ? await selectDeclaration(current) : undefined;
  if (!current || !declaration) {
    return {unresolvedAlias};
  }

  const evidence = createDeclarationEvidence(
    declaration,
    await checker.getFullyQualifiedName(current),
    current.name
  );
  const packageIdentity = packageIdentityFromPath(evidence.fileName);
  if (packageIdentity) evidence.package = packageIdentity;
  return {declaration: evidence, unresolvedAlias};
}

function extractSegments(node: TaggedTemplateNode): {
  parts: TemplatePart[];
  staticSegments: TaggedTemplateSegment[];
} {
  const template = node.template;
  const parts: TemplatePart[] =
    template.kind === SyntaxKind.NoSubstitutionTemplateLiteral
      ? [template]
      : [template.head, ...template.templateSpans.map((span) => span.literal)];
  const staticSegments = parts.map((part) => {
    const rawText = part.rawText ?? rawTextFromSource(part);
    const rawStart = part.getStart() + 1;
    return {
      rawRange: {
        start: rawStart,
        end: rawStart + rawText.length,
      },
      rawText,
      ...(part.templateFlags & TokenFlags.ContainsInvalidEscape
        ? {}
        : {cookedText: part.text}),
    };
  });

  return {parts, staticSegments};
}

function rawTextFromSource(part: TemplatePart): string {
  const text = part.getText();
  return part.kind === SyntaxKind.NoSubstitutionTemplateLiteral ||
    part.kind === SyntaxKind.TemplateTail
    ? text.slice(1, -1)
    : text.slice(1, -2);
}
