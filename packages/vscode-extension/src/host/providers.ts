import type {
  MarkupCompletion,
  MarkupHover,
  SourceRange,
  TemplateAnalysisResult,
} from '@ts7-lit-analyzer/analyzer-core';
import {
  Color,
  ColorInformation,
  ColorPresentation,
  TextEdit,
  CompletionItem,
  CompletionItemKind,
  Diagnostic,
  DiagnosticSeverity,
  Hover,
  languages,
  MarkdownString,
  Range,
  Uri,
  workspace,
  type CancellationToken,
  type Disposable,
  type HoverProvider,
  type DocumentColorProvider,
  type TextDocument,
} from 'vscode';
import {NameContinuation} from './name-continuation.js';
import {FeatureStartup} from './feature-startup.js';
import {EditorWork, type FeatureKind} from './work.js';
import type {CoordinatorLogger} from './logging.js';
import type {EditorAnalysisCoordinator} from './coordinator.js';
import {definitionLinks} from './declaration-navigation.js';
import type {
  ServerProject,
  AnalyzerWork,
} from '@ts7-lit-analyzer/analyzer-core/server';
import type {TrackedDocument} from './documents.js';
import type {Publication, PublicationResult} from './server-analysis.js';

const kinds = {
  property: CompletionItemKind.Property,
  tag: CompletionItemKind.Class,
  event: CompletionItemKind.Event,
  attribute: CompletionItemKind.Field,
  toggle: CompletionItemKind.Field,
  literal: CompletionItemKind.EnumMember,
  slot: CompletionItemKind.Value,
  css: CompletionItemKind.Property,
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

function documentation(text: string) {
  // appendText escapes Markdown, but also makes every space nonbreaking.
  // Protect literal entities first, then restore only generated spaces.
  const body = new MarkdownString().appendText(text.replaceAll('&', '&amp;'));
  body.value = body.value.replaceAll('&nbsp;', ' ');
  return body;
}

function renderHover(document: TextDocument, hover: MarkupHover) {
  const body = new MarkdownString().appendCodeblock(
    hover.signature,
    hover.language ?? 'typescript'
  );
  if (hover.detail) body.appendCodeblock(hover.detail, 'typescript');
  if (hover.documentationMarkdown)
    body.appendMarkdown('\n\n' + hover.documentationMarkdown);
  if (hover.documentation)
    body.appendMarkdown('\n\n' + documentation(hover.documentation).value);
  return new Hover(body, range(document, hover.range));
}

function completions(
  document: TextDocument,
  items: readonly MarkupCompletion[]
) {
  const width = String(items.length).length;
  return items.map((item, index) => {
    // VS Code discards suggestions with a blank label.
    const completion = new CompletionItem(item.label || '""', kinds[item.kind]);
    if (item.componentEvent) {
      const {tagName, documentedType} = item.componentEvent;
      const type = (item.typeText ?? documentedType)
        ?.replace(/\s+/g, ' ')
        .trim();
      completion.label = {
        label: item.label,
        description: type ? tagName + ' · ' + type : tagName,
      };
    }
    completion.range = range(document, item.range);
    completion.insertText = item.insertText;
    if (item.sortText) completion.sortText = item.sortText;
    if (
      item.kind === 'event' ||
      item.kind === 'property' ||
      item.kind === 'attribute' ||
      item.kind === 'toggle'
    ) {
      // Preserve core order for equally matching suggestions.
      completion.sortText = String(index).padStart(width, '0');
    }

    if (item.typeText) {
      completion.detail = item.typeText;
    }
    if (item.documentationMarkdown) {
      completion.documentation = new MarkdownString(item.documentationMarkdown);
    } else if (item.documentation) {
      completion.documentation = documentation(item.documentation);
    }
    return completion;
  });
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

export class LitProviders implements Publication, Disposable {
  readonly hover: HoverProvider;
  readonly colors: DocumentColorProvider;
  private readonly diagnostics = languages.createDiagnosticCollection(source);
  private readonly registrations: Disposable[];
  private readonly continuation: NameContinuation;

  readonly startup: FeatureStartup;
  constructor(
    current: () => EditorAnalysisCoordinator | undefined,
    logger?: CoordinatorLogger
  ) {
    const startup = (this.startup = new FeatureStartup(current));
    // Wait only on the cold path. Attach the total time to the eventual
    // request, including a cancellation before a coordinator was available.
    function admission(
      document: TextDocument,
      offset: number | undefined,
      token: CancellationToken,
      kind: FeatureKind
    ) {
      const version = document.version;
      const wait = logger?.debugEnabled
        ? {session: logger.debugSession, started: performance.now()}
        : undefined;
      const candidate = startup.admit(
        document,
        offset,
        token,
        kind === 'hover' || kind === 'completion' ? kind : undefined
      );
      if (candidate && !(candidate instanceof Promise))
        return {...candidate, wait: undefined};

      // The document can acquire an owner while a request waits for the
      // server. Never attribute a cancelled wait to a replacement connection.
      const session = startup.session;
      function rejected(reason: 'skipped' | 'stale') {
        if (!wait || !logger) return;
        const owner =
          session === startup.session &&
          document.version === version &&
          !document.isClosed
            ? current()
            : undefined;
        const trace = owner
          ? owner.beginFeature(document.uri, kind, version, offset ?? 0, wait)
          : new EditorWork(logger).feature(
              undefined,
              kind,
              document.fileName,
              version,
              offset ?? 0,
              wait
            );
        trace?.finish(token.isCancellationRequested ? 'cancelled' : reason);
      }
      if (!candidate) {
        rejected('skipped');
        return;
      }
      return candidate.then((answer) => {
        if (
          answer &&
          answer.owner === current() &&
          version === document.version &&
          !document.isClosed
        )
          return {...answer, wait};
        rejected('stale');
        return undefined;
      });
    }

    async function request<T extends object | undefined>(
      document: TextDocument,
      token: CancellationToken,
      kind: Exclude<FeatureKind, 'completion'>,
      offset: number | undefined,
      feature: (
        project: ServerProject,
        signal: AbortSignal,
        work?: AnalyzerWork
      ) => Promise<T | (() => T)>,
      initialHover?: (hover: MarkupHover) => T
    ) {
      const version = document.version;
      const candidate = admission(document, offset, token, kind);
      const currentRequest =
        candidate instanceof Promise ? await candidate : candidate;
      if (!currentRequest) return;
      const initial = currentRequest.markup;
      if (initial?.kind === 'hover' && initialHover && initial.current())
        return initialHover(initial.hover);
      const {owner, wait} = currentRequest;
      const trace = owner.beginFeature(
        document.uri,
        kind,
        version,
        offset ?? 0,
        wait
      );
      if (
        token.isCancellationRequested ||
        (offset !== undefined &&
          !owner.mayContainTemplate(document.uri, offset))
      ) {
        trace?.finish(token.isCancellationRequested ? 'cancelled' : 'skipped');
        return;
      }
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
            const value = await feature(project, signal, trace?.work);
            // Capture the view after possible lazy enrichment, before a
            // queued successor can replace the result of this request.
            valid = owner.featureGuard(document.uri);
            return value;
          },
          trace
        );
        if (
          owner === current() &&
          valid?.() &&
          !token.isCancellationRequested &&
          document.version === version
        ) {
          const value = typeof result === 'function' ? result() : result;
          const count = Array.isArray(value) ? value.length : value ? 1 : 0;
          trace?.finish(count ? 'returned' : 'empty', count);
          return value;
        }
        trace?.finish(token.isCancellationRequested ? 'cancelled' : 'stale');
        return undefined;
      } catch (error) {
        trace?.finish(token.isCancellationRequested ? 'cancelled' : 'failed');
        throw error;
      } finally {
        subscription.dispose();
      }
    }

    this.hover = {
      provideHover(document, position, token) {
        const offset = document.offsetAt(position);
        return request(
          document,
          token,
          'hover',
          offset,
          async (project, signal) => {
            const hover = await project.templates.hover(
              document.fileName,
              offset,
              {signal}
            );
            return hover
              ? () =>
                  project.templates.isMarkupDocumentationCurrent(hover)
                    ? renderHover(document, hover)
                    : undefined
              : undefined;
          },
          (hover) => renderHover(document, hover)
        );
      },
    };

    const colorVersions = new WeakMap<
      TextDocument,
      {version: number; current: () => boolean}
    >();
    this.colors = {
      async provideDocumentColors(document, token) {
        const version = document.version;
        const result = await request(
          document,
          token,
          'colors',
          undefined,
          async (project, signal) => {
            const colors = await project.templates.documentColors(
              document.fileName,
              {signal}
            );
            return colors.map(
              ({range: span, color}) =>
                new ColorInformation(
                  range(document, span),
                  new Color(color.red, color.green, color.blue, color.alpha)
                )
            );
          }
        );
        const guard = current()?.featureGuard(document.uri);
        if (result && document.version === version && guard)
          colorVersions.set(document, {version, current: guard});
        return result;
      },
      provideColorPresentations(color, {document, range: original}, token) {
        const prior = colorVersions.get(document);
        if (prior?.version !== document.version || !prior.current()) return;
        const span = {
          start: document.offsetAt(original.start),
          end: document.offsetAt(original.end),
        };
        return request(
          document,
          token,
          'colorPresentation',
          span.start,
          async (project, signal) => {
            const presentations = await project.templates.colorPresentations(
              document.fileName,
              span,
              color,
              {signal}
            );
            return presentations.map(({label, edit}) => {
              const result = new ColorPresentation(label);
              result.textEdit = TextEdit.replace(
                range(document, edit.range),
                edit.newText
              );
              return result;
            });
          }
        );
      },
    };
    const continuation = new NameContinuation(current);
    this.continuation = continuation;
    this.registrations = [
      this.continuation,
      languages.registerCompletionItemProvider(
        selector,
        {
          async provideCompletionItems(document, position, token, context) {
            const offset = document.offsetAt(position);
            const version = document.version;
            const candidate = admission(document, offset, token, 'completion');
            const currentRequest =
              candidate instanceof Promise ? await candidate : candidate;
            if (!currentRequest) return;
            const initial = currentRequest.markup;
            if (
              initial?.kind === 'completion' &&
              initial.current() &&
              !token.isCancellationRequested
            )
              return completions(document, initial.items);
            const {owner, wait} = currentRequest;
            if (
              token.isCancellationRequested ||
              !owner.mayContainTemplate(document.uri, offset)
            ) {
              owner
                .beginFeature(
                  document.uri,
                  'completion',
                  document.version,
                  offset,
                  wait
                )
                ?.finish(
                  token.isCancellationRequested ? 'cancelled' : 'skipped'
                );
              return;
            }
            const ready = continuation.take(document, offset);
            if (ready) {
              const trace = owner.beginFeature(
                document.uri,
                'completion',
                document.version,
                offset,
                wait
              );
              if (trace) {
                trace.mode = 'continuation';
                trace.finish(ready.length ? 'returned' : 'empty', ready.length);
              }
              continuation.offered(document, offset, ready);
              return completions(document, ready);
            }
            const finish =
              context.triggerCharacter === '<'
                ? continuation.track(document, offset)
                : undefined;
            try {
              const controller = new AbortController();
              const subscription = token.onCancellationRequested(() =>
                controller.abort()
              );
              try {
                const answer = await owner.completion(
                  document.uri,
                  version,
                  offset,
                  controller.signal,
                  wait
                );
                if (
                  owner === current() &&
                  !token.isCancellationRequested &&
                  document.version === version &&
                  answer?.valid()
                ) {
                  continuation.offered(document, offset, answer.items);
                  return completions(document, answer.items);
                }
                return undefined;
              } finally {
                subscription.dispose();
              }
            } finally {
              finish?.();
            }
          },
        },
        '<',
        '.',
        '?',
        '@',
        ' ',
        ':',
        '(',
        '-',
        '=',
        '"',
        "'"
      ),
      languages.registerColorProvider(selector, this.colors),
      languages.registerHoverProvider(selector, this.hover),
      languages.registerDefinitionProvider(selector, {
        provideDefinition(document, position, token) {
          const offset = document.offsetAt(position);
          return request(
            document,
            token,
            'definition',
            offset,
            async (project, signal, work) => {
              const definition = await project.templates.definition(
                document.fileName,
                offset,
                {signal}
              );
              if (!definition) return;
              return definitionLinks(
                project,
                definition,
                range(document, definition.originRange),
                signal,
                undefined,
                work
              );
            }
          );
        },
      }),
    ];
  }

  current(documents: readonly TrackedDocument[]) {
    return this.liveDocuments(documents) instanceof Map;
  }

  outdated(documents: readonly TrackedDocument[]) {
    const checked = this.liveDocuments(documents);
    return checked instanceof Map ? undefined : checked.uri;
  }

  private liveDocuments(
    documents: readonly TrackedDocument[]
  ):
    | Map<string, TextDocument>
    | Extract<PublicationResult, {status: 'rejected'}> {
    // A source-control model can share the file name of a tracked editor.
    // analyzeScope verifies result order, so keep each captured URI paired
    // with its result instead of choosing a model by path.
    const open = new Map(
      workspace.textDocuments.map((doc) => [doc.uri.toString(true), doc])
    );
    for (const expected of documents) {
      const document = open.get(expected.uri);
      if (!document || document.version !== expected.version) {
        return {
          status: 'rejected',
          reason: document ? 'versionMismatch' : 'missingDocument',
          fileName: expected.fileName,
          uri: expected.uri,
          expectedVersion: expected.version,
          ...(document && {currentVersion: document.version}),
        };
      }
    }
    return open;
  }

  publish(
    results: readonly TemplateAnalysisResult[],
    documents: readonly TrackedDocument[],
    retained: readonly TrackedDocument[] = [],
    restore?: ReadonlyMap<string, TemplateAnalysisResult['diagnostics']>
  ): PublicationResult {
    let skippedDiagnostics = 0;
    const entries: [Uri, Diagnostic[]][] = [];
    const open = this.liveDocuments([...documents, ...retained]);
    if (!(open instanceof Map)) return open;
    const append = (
      expected: TrackedDocument,
      items: TemplateAnalysisResult['diagnostics']
    ) => {
      const document = open.get(expected.uri)!;
      const diagnostics: Diagnostic[] = [];
      for (const item of items) {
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
    };
    for (const [index, result] of results.entries()) {
      const expected = documents[index];
      if (!expected || expected.fileName !== result.fileName) {
        return {
          status: 'rejected',
          reason: 'untrackedResult',
          fileName: result.fileName,
        };
      }
      append(expected, result.diagnostics);
    }
    if (restore)
      for (const expected of retained) {
        const items = restore.get(expected.uri);
        if (items) append(expected, items);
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
    this.startup.dispose();
    for (const registration of this.registrations) registration.dispose();
    this.diagnostics.dispose();
  }
}
