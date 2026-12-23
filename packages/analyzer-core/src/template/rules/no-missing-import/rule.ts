import {readProgramSource} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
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
import {defineRule, type RuleContext} from '../../rule-engine/context.js';
import {nodeAt} from '../../semantics/nodes.js';

export const rule = defineRule({
  id: 'no-missing-import',
  defaults: 'off',
  strict: 'warn',

  create(context, report) {
    let graph: ReturnType<typeof reachability> | undefined;
    return {
      async element({document, element}) {
        const {tagName: tag, tagRange: range} = element;
        if (element.namespace === 'svg') {
          return;
        }

        const record = context.targets.component(tag);
        if (!range || !record) {
          return;
        }

        const paths = new Set<string>();

        for (const registration of record.registrations) {
          if (registration.tagName !== tag || registration.scope !== 'global') {
            continue;
          }

          const source = await readProgramSource(
            context.checks.program,
            registration.fileName
          );

          if (!source || source.isDeclarationFile) {
            continue;
          }

          const node = nodeAt(source, registration.range);
          if (node && (isCallExpression(node) || isDecorator(node))) {
            paths.add(source.fileName);
          }
        }

        const [target] = paths;
        if (paths.size !== 1) {
          return;
        }

        const source = await context.checks.source();
        if (!source || target === source.fileName) {
          return;
        }

        graph ??= reachability(context, source);
        const {visited, incomplete} = await graph;
        if (visited.has(target)) {
          return;
        }

        if (incomplete) {
          context.incomplete(
            'import-path-unavailable',
            `Cannot verify the registration path for <${tag}>.`,
            range
          );
        } else {
          report({
            document,
            range,
            message: `No static import path to the registration of <${tag}>.`,
          });
        }
      },
    };
  },
});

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
    if (visited.has(file.fileName)) {
      continue;
    }

    visited.add(file.fileName);
    if (uncertain(file)) {
      incomplete = true;
    }

    for (const statement of file.statements) {
      if (!isImportDeclaration(statement) && !isExportDeclaration(statement)) {
        continue;
      }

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
        ) {
          continue;
        }
      } else if (
        statement.isTypeOnly ||
        (statement.exportClause &&
          isNamedExports(statement.exportClause) &&
          statement.exportClause.elements.length &&
          statement.exportClause.elements.every((item) => item.isTypeOnly))
      ) {
        continue;
      }

      const specifier = statement.moduleSpecifier;
      if (!specifier || !isStringLiteralLikeNode(specifier)) {
        continue;
      }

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
      if (visited.has(name)) {
        continue;
      }

      if (/\.d\.[cm]?ts$/.test(name)) {
        if (!/^lit(?:-html)?(?:\/|$)/.test(specifier.text)) {
          incomplete = true;
        }

        continue;
      }

      const next = await readProgramSource(context.checks.program, name);
      if (next) {
        pending.push(next);
      } else {
        incomplete = true;
      }
    }
  }

  return {visited, incomplete};
}
