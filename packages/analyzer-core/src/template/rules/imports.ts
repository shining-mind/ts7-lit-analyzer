import {
  isImportDeclaration,
  isExportDeclaration,
  isNamedImports,
  isNamedExports,
  isStringLiteralLikeNode,
  isCallExpression,
  isDecorator,
  SyntaxKind,
  type SourceFile,
  type Node,
} from 'typescript/ast';
import type {RuleContext} from './policy.js';
import type {Targets} from './targets.js';
import {nodeAt} from './nodes.js';
import {candidate} from './builtins.js';

function uncertain(node: Node): boolean {
  return (
    (isCallExpression(node) &&
      (node.expression.kind === SyntaxKind.ImportKeyword ||
        node.expression.getText() === 'require')) ||
    !!node.forEachChild((child) => uncertain(child) || undefined)
  );
}

async function reachability(context: RuleContext, source: SourceFile) {
  const visited = new Set<string>();
  const pending = [source];
  let incomplete = false;

  for (const file of pending) {
    if (visited.has(file.fileName)) continue;
    visited.add(file.fileName);
    if (uncertain(file)) incomplete = true;

    for (const statement of file.statements) {
      if (!isImportDeclaration(statement) && !isExportDeclaration(statement))
        continue;
      if (isImportDeclaration(statement)) {
        const clause = statement.importClause;
        const named = clause?.namedBindings;
        if (
          clause?.phaseModifier === SyntaxKind.TypeKeyword ||
          (!clause?.name &&
            named &&
            isNamedImports(named) &&
            named.elements.length &&
            named.elements.every((item) => item.isTypeOnly))
        )
          continue;
      } else if (
        statement.isTypeOnly ||
        (statement.exportClause &&
          isNamedExports(statement.exportClause) &&
          statement.exportClause.elements.length &&
          statement.exportClause.elements.every((item) => item.isTypeOnly))
      )
        continue;
      const specifier = statement.moduleSpecifier;
      if (!specifier || !isStringLiteralLikeNode(specifier)) continue;
      const resolved =
        await context.checks.program.getResolvedModuleFromModuleSpecifier(
          specifier,
          file.fileName
        );

      if (!resolved) {
        incomplete = true;
        continue;
      }

      const name = resolved.resolvedFileName;
      if (visited.has(name)) continue;
      if (/\.d\.[cm]?ts$/.test(name)) {
        if (!/^lit(?:-html)?(?:\/|$)/.test(specifier.text)) incomplete = true;
        continue;
      }

      const next = await context.checks.program.getSourceFile(name);
      if (next) pending.push(next);
      else incomplete = true;
    }
  }

  return {visited, incomplete};
}

export async function checkImports(targets: Targets) {
  const {context} = targets;
  let graph: Awaited<ReturnType<typeof reachability>> | undefined;

  for (const document of context.documents) {
    if (document.hasStaticValueUncertainty) continue;

    for (const {tagName: tag, tagRange: range} of document.elements) {
      const record = targets.component(tag);
      if (!range || !record) continue;
      const paths = new Set<string>();

      for (const registration of record.registrations) {
        if (registration.tagName !== tag || registration.scope !== 'global')
          continue;
        const source = await context.checks.program.getSourceFile(
          registration.fileName
        );

        if (!source || source.isDeclarationFile) continue;
        const node = nodeAt(source, registration.range);
        if (node && (isCallExpression(node) || isDecorator(node)))
          paths.add(source.fileName);
      }

      const [target] = paths;
      if (paths.size !== 1) continue;
      const source = await context.checks.source();
      if (!source || target === source.fileName) continue;
      graph ??= await reachability(context, source);
      if (graph.visited.has(target)) continue;
      if (graph.incomplete)
        context.incomplete(
          'import-path-unavailable',
          `Cannot verify the registration path for <${tag}>.`,
          range
        );
      else
        candidate(context, 'no-missing-import', {
          document,
          range,
          message: `No static import path to the registration of <${tag}>.`,
        });
    }
  }
}
