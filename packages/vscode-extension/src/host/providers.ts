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
  type TextDocument,
} from 'vscode';
import type {EditorAnalysisCoordinator} from './coordinator.js';
import type {CoordinatorLogger} from './logging.js';
import type {DocumentVersions} from './run-acceptance.js';
import type {Feature, Publication} from './server-analysis.js';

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

function targetPosition(text: string, offset: number): Position {
  const lines = text.slice(0, offset).split(/\r\n|[\r\n]/);
  return new Position(lines.length - 1, lines.at(-1)!.length);
}

export class LitProviders implements Publication, Disposable {
  readonly hover: HoverProvider;
  private readonly diagnostics = languages.createDiagnosticCollection(source);
  private readonly registrations: Disposable[];
  private readonly logger: CoordinatorLogger;

  constructor(
    current: () => EditorAnalysisCoordinator | undefined,
    logger: CoordinatorLogger
  ) {
    this.logger = logger;
    async function request<T>(
      document: TextDocument,
      token: CancellationToken,
      feature: Feature<T>
    ) {
      const owner = current();
      if (!owner || token.isCancellationRequested) return;
      const version = document.version;
      const controller = new AbortController();
      const subscription = token.onCancellationRequested(() =>
        controller.abort()
      );
      try {
        const result = await owner.feature(
          document.uri,
          version,
          controller.signal,
          feature
        );
        if (
          owner === current() &&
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
          const hover = await project.templates.hoverProperty(
            document.fileName,
            offset,
            {signal}
          );
          if (!hover) return;
          const body = new MarkdownString().appendCodeblock(
            `${hover.name}: ${hover.typeText}`,
            'typescript'
          );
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
            const prefix = /\.([^\s.="'<>]*)$/u.exec(
              document.lineAt(position).text.slice(0, position.character)
            )?.[1];
            if (prefix === undefined) return;
            const replace = new Range(
              document.positionAt(offset - prefix.length),
              position
            );
            return request(document, token, async (project, signal) => {
              const items = await project.templates.completeProperties(
                document.fileName,
                offset,
                {signal}
              );
              return items.map((item) => {
                const completion = new CompletionItem(
                  item.name,
                  CompletionItemKind.Property
                );
                completion.range = replace;
                if (item.typeText) completion.detail = item.typeText;
                if (item.documentation)
                  completion.documentation = new MarkdownString().appendText(
                    item.documentation
                  );
                return completion;
              });
            });
          },
        },
        '.'
      ),
      languages.registerHoverProvider(selector, this.hover),
      languages.registerDefinitionProvider(selector, {
        provideDefinition(document, position, token) {
          const offset = document.offsetAt(position);
          return request(document, token, async (project, signal) => {
            const definition = await project.templates.definitionProperty(
              document.fileName,
              offset,
              {signal}
            );
            if (!definition) return;
            const {fileName, range: span} = definition.target;
            const text = await project.sourceText(fileName);
            if (text === undefined || span.start < 0 || span.end > text.length)
              return;
            const targetRange = new Range(
              targetPosition(text, span.start),
              targetPosition(text, span.end)
            );
            return [
              {
                originSelectionRange: range(document, definition.originRange),
                targetUri: Uri.file(fileName),
                targetRange,
                targetSelectionRange: targetRange,
              },
            ];
          });
        },
      }),
    ];
  }

  publish(
    results: readonly TemplateAnalysisResult[],
    documents: DocumentVersions
  ): void {
    const entries: [Uri, Diagnostic[]][] = [];
    const open = new Map(
      workspace.textDocuments.map((doc) => [doc.fileName, doc])
    );
    for (const result of results) {
      const document = open.get(result.fileName);
      if (
        !document ||
        documents.get(document.uri.toString(true))?.version !== document.version
      )
        return;
      const diagnostics = result.diagnostics.map((item) => {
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
      });
      entries.push([document.uri, diagnostics]);
    }

    this.diagnostics.set(entries);
    for (const result of results) {
      for (const issue of result.issues) {
        this.logger.normal('analysis.incomplete', {
          code: issue.code,
          file: issue.fileName ?? result.fileName,
          range: issue.range,
        });
      }
    }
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
