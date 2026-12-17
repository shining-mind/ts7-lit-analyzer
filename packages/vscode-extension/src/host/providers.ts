import type {
  SourceRange,
  TemplateAnalysisResult,
} from '@ts7-lit-analyzer/analyzer-core';
import {
  CompletionItem,
  CompletionItemKind,
  Diagnostic,
  DiagnosticSeverity,
  Hover,
  languages,
  MarkdownString,
  Position,
  Range,
  Uri,
  workspace,
  type CancellationToken,
  type Disposable,
  type HoverProvider,
  type DefinitionLink,
  type TextDocument,
} from 'vscode';
import type {EditorAnalysisCoordinator} from './coordinator.js';
import type {TrackedDocument} from './documents.js';
import type {
  Feature,
  Publication,
  PublicationResult,
} from './server-analysis.js';

const kinds = {
  property: CompletionItemKind.Property,
  tag: CompletionItemKind.Class,
  event: CompletionItemKind.Event,
  attribute: CompletionItemKind.Field,
  toggle: CompletionItemKind.Field,
  literal: CompletionItemKind.EnumMember,
  slot: CompletionItemKind.Value,
};

const source = 'ts7-lit-analyzer';
const selector = [
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
].map((language) => ({scheme: 'file', language}));

function range(document: TextDocument, span: SourceRange) {
  return new Range(
    document.positionAt(span.start),
    document.positionAt(span.end)
  );
}

function renderDiagnostic(
  document: TextDocument,
  length: number,
  item: TemplateAnalysisResult['diagnostics'][number]
): Diagnostic | undefined {
  // positionAt clamps out-of-bounds offsets. Never move a bad diagnostic
  // onto a different token or let it suppress valid sibling findings.
  const {start, end} = item.range;
  if (
    item.fileName !== document.fileName ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    end > length
  )
    return;
  try {
    const diagnostic = new Diagnostic(
      range(document, item.range),
      item.message,
      item.severity === 'warning'
        ? DiagnosticSeverity.Warning
        : DiagnosticSeverity.Error
    );
    diagnostic.source = source;
    diagnostic.code = item.source;
    return diagnostic;
  } catch {
    // Limit recovery to one conversion. Collection and batch errors propagate.
    return undefined;
  }
}

function targetPosition(text: string, offset: number): Position {
  const lines = text.slice(0, offset).split(/\r\n|[\r\n]/);
  return new Position(lines.length - 1, lines.at(-1)!.length);
}

export class LitProviders implements Publication, Disposable {
  readonly hover: HoverProvider;
  private readonly diagnostics = languages.createDiagnosticCollection(source);
  private readonly registrations: Disposable[];

  constructor(current: () => EditorAnalysisCoordinator | undefined) {
    async function request<T>(
      document: TextDocument,
      token: CancellationToken,
      feature: Feature<T>
    ) {
      const owner = current();
      if (!owner || token.isCancellationRequested) return;
      const version = document.version;
      let valid: (() => boolean) | undefined;
      const controller = new AbortController();
      const subscription = token.onCancellationRequested(() =>
        controller.abort()
      );
      try {
        const result = await owner.feature(
          document.uri,
          version,
          controller.signal,
          async (project, signal) => {
            const value = await feature(project, signal);
            // Capture the view after possible lazy enrichment, before a
            // queued successor can replace the result of this request.
            valid = owner.featureGuard(document.uri);
            return value;
          }
        );
        if (
          owner === current() &&
          valid?.() &&
          !token.isCancellationRequested &&
          document.version === version
        )
          return result;
        return undefined;
      } finally {
        subscription.dispose();
      }
    }

    this.hover = {
      provideHover(document, position, token) {
        const offset = document.offsetAt(position);
        return request(document, token, async (project, signal) => {
          const hover = await project.templates.hover(
            document.fileName,
            offset,
            {signal}
          );
          if (!hover) return;
          const body = new MarkdownString().appendCodeblock(
            hover.signature,
            'typescript'
          );
          if (hover.detail) {
            body.appendCodeblock(hover.detail, 'typescript');
          }
          if (hover.documentation)
            body.appendText('\n\n' + hover.documentation);
          return new Hover(body, range(document, hover.range));
        });
      },
    };

    this.registrations = [
      languages.registerCompletionItemProvider(
        selector,
        {
          provideCompletionItems(document, position, token) {
            const offset = document.offsetAt(position);
            if (!current()?.mayContainTemplate(document.uri, offset)) return;
            return request(document, token, async (project, signal) => {
              const items = await project.templates.complete(
                document.fileName,
                offset,
                {signal}
              );
              return items.map((item) => {
                // VS Code discards suggestions with a blank label.
                const completion = new CompletionItem(
                  item.label || '""',
                  kinds[item.kind]
                );
                completion.range = range(document, item.range);
                completion.insertText = item.insertText;
                if (item.typeText) {
                  completion.detail = item.typeText;
                }
                if (item.documentation) {
                  completion.documentation = new MarkdownString().appendText(
                    item.documentation
                  );
                }
                return completion;
              });
            });
          },
        },
        '<',
        '.',
        '?',
        '@',
        ' ',
        '=',
        '"',
        "'"
      ),
      languages.registerHoverProvider(selector, this.hover),
      languages.registerDefinitionProvider(selector, {
        provideDefinition(document, position, token) {
          const offset = document.offsetAt(position);
          return request(document, token, async (project, signal) => {
            const definition = await project.templates.definition(
              document.fileName,
              offset,
              {signal}
            );
            if (!definition) return;
            const links: DefinitionLink[] = [];
            const sources = new Map<string, string | undefined>();
            const originSelectionRange = range(
              document,
              definition.originRange
            );
            for (const target of [
              definition.target,
              ...(definition.additionalTargets ?? []),
            ]) {
              signal.throwIfAborted();
              const {
                fileName,
                range: span,
                identifierRange: selection,
              } = target;
              if (
                !selection ||
                selection.start < span.start ||
                selection.end > span.end ||
                selection.end <= selection.start
              ) {
                continue;
              }

              if (!sources.has(fileName)) {
                sources.set(fileName, await project.sourceText(fileName));
              }
              const text = sources.get(fileName);
              if (
                text === undefined ||
                span.start < 0 ||
                span.end > text.length
              ) {
                continue;
              }
              links.push({
                originSelectionRange,
                targetUri: Uri.file(fileName),
                targetRange: new Range(
                  targetPosition(text, span.start),
                  targetPosition(text, span.end)
                ),
                targetSelectionRange: new Range(
                  targetPosition(text, selection.start),
                  targetPosition(text, selection.end)
                ),
              });
            }
            return links.length ? links : undefined;
          });
        },
      }),
    ];
  }

  publish(
    results: readonly TemplateAnalysisResult[],
    documents: readonly TrackedDocument[]
  ): PublicationResult {
    let skippedDiagnostics = 0;
    const entries: [Uri, Diagnostic[]][] = [];
    // A source-control model can share the file name of a tracked editor.
    // analyzeScope verifies result order, so keep each captured URI paired
    // with its result instead of choosing a model by path.
    const open = new Map(
      workspace.textDocuments.map((doc) => [doc.uri.toString(true), doc])
    );
    for (const [index, result] of results.entries()) {
      const expected = documents[index];
      if (!expected || expected.fileName !== result.fileName) {
        return {
          status: 'rejected',
          reason: 'untrackedResult',
          fileName: result.fileName,
        };
      }
      const document = open.get(expected.uri);
      if (!document || document.version !== expected.version) {
        return {
          status: 'rejected',
          reason: document ? 'versionMismatch' : 'missingDocument',
          fileName: result.fileName,
          uri: expected.uri,
          expectedVersion: expected.version,
          ...(document && {currentVersion: document.version}),
        };
      }

      const diagnostics: Diagnostic[] = [];
      for (const item of result.diagnostics) {
        const diagnostic = renderDiagnostic(
          document,
          expected.text.length,
          item
        );
        if (!diagnostic) {
          skippedDiagnostics++;
          continue;
        }
        diagnostics.push(diagnostic);
      }
      entries.push([document.uri, diagnostics]);
    }

    this.diagnostics.set(entries);
    return skippedDiagnostics
      ? {status: 'partial', skippedDiagnostics}
      : {status: 'accepted'};
  }

  clear(uris: Iterable<string>): void {
    for (const uri of uris) this.diagnostics.delete(Uri.parse(uri));
  }

  reset(): void {
    this.diagnostics.clear();
  }

  dispose(): void {
    for (const registration of this.registrations) registration.dispose();
    this.diagnostics.dispose();
  }
}
