import {
  readProgramSource,
  mayConfigureMembers,
  countWork,
  checkConsumer,
  bindAnalyzerWork,
  type ManifestClassDocumentation,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {bindingOrder} from './binding-order.js';
import {markupDefinition, type MarkupDefinition} from './markup-definition.js';
import {
  markupPosition,
  svgChildContext,
  type MarkupPosition,
} from './markup-position.js';
import {
  completeMarkup,
  markupHover,
  type MarkupCompletion,
  type MarkupHover,
} from './markup-features.js';
import {HtmlVocabulary} from './semantics/html-data.js';
import type {SemanticInput} from './semantics/context.js';
import {CurrentResults} from './current-results.js';
import {contextFor} from '../project-context.js';
import {
  BindingContext,
  type ExpressionTypes,
  settleAll,
} from './binding-context.js';
import {RulePolicy} from './rule-engine/policy.js';
import type {RuleDefinition} from './rule-engine/context.js';
import {declarationsIn, evidence} from './semantics/evidence.js';
import {builtins} from './rules/builtins.js';
import {runRules} from './rule-engine/runner.js';
import {AnalysisCapability} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {
  currentSnapshotOnly,
  forEnrichment,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {
  AnalysisIssue,
  DeclarationEvidence,
  DiscoveryOperationOptions,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';

import type {AnalyzerDiagnostic, SourceRange} from '../contracts.js';
import type {LazyRegistrySession, RegistrySession} from '../session.js';
import {
  capabilityStatus,
  componentEntry,
  findProperty,
  memberDeclaration,
  type RegistryView,
} from '../registry.js';
import {deepFreeze} from './deep-freeze.js';
import {
  projectTemplateEdits,
  type EditableDocument,
  type EditProjection,
  type TemplateEdit,
} from './edit-projection.js';
import {scanHtmlPropertyName} from './html-scanner.js';
import type {LitBindingRecord, LitTemplateDocument} from './lit-document.js';
import type {CssTemplateDocument} from './css-document.js';
import type {
  CssColor,
  CssColorInformation,
  CssColorPresentation,
} from './css-service.js';
import {cssComponentIds} from './css-metadata.js';
import {templateCssSelectors} from './css-selectors.js';
import type {TemplateLanguages} from './language.js';
import {mapSourcePosition} from './source-map.js';
import {
  TemplateDocumentsCache,
  type PreparedTemplates,
  type TemplateAnalysisOptions,
} from './documents.js';
export type {TemplateAnalysisOptions} from './documents.js';

export interface TemplateAnalysisResult {
  projectId: string;
  snapshotId: string;
  generation: number;
  fileName: string;
  diagnostics: readonly AnalyzerDiagnostic[];
  issues: readonly AnalysisIssue[];
  documents: readonly LitTemplateDocument[];
  cssDocuments: readonly CssTemplateDocument[];
}

export interface PropertyCompletionItem {
  name: string;
  documentation?: string;
  typeText?: string;
}

export interface PropertyHover {
  name: string;
  range: SourceRange;
  typeText: string;
  documentation?: string;
}

export interface PropertyDefinition {
  originRange: SourceRange;
  target: DeclarationEvidence;
}

export interface TemplateAnalysisSession {
  complete(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<readonly MarkupCompletion[]>;
  hover(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<MarkupHover | undefined>;
  definition(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<MarkupDefinition | undefined>;
  documentColors(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<readonly CssColorInformation[]>;
  colorPresentations(
    fileName: string,
    range: SourceRange,
    color: CssColor,
    options?: DiscoveryOperationOptions
  ): Promise<readonly CssColorPresentation[]>;
  /** Map one virtual batch to original UTF-16 ranges without changing the source. */
  projectEdits(
    result: TemplateAnalysisResult,
    document: EditableDocument,
    edits: readonly TemplateEdit[],
    options?: DiscoveryOperationOptions
  ): Promise<EditProjection>;
  /** Check distinct sources once on one final view, preserving input positions. */
  analyzeFiles(
    fileNames: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<readonly TemplateAnalysisResult[]>;
  analyzeFile(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<TemplateAnalysisResult>;
  completeProperties(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<readonly PropertyCompletionItem[]>;
  hoverProperty(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<PropertyHover | undefined>;
  definitionProperty(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<PropertyDefinition | undefined>;
  current(): TemplateAnalysisResult | undefined;
}

/** One request for names from current markup. It cannot observe the pending batch. */
interface PreparedNameRequest {
  readonly fileName: string;
  readonly offset: number;
  readonly signal: AbortSignal;
  deliver(
    items: readonly MarkupCompletion[],
    documentationCurrent?: () => boolean
  ): void;
}

/** Attach requests to the lifetime of a single prepared batch. */
export type PreparedNames = (
  accept: (request: PreparedNameRequest) => void
) => () => void;

export interface ServerTemplateSession extends TemplateAnalysisSession {
  /** Recheck documentation after the host's asynchronous delivery steps. */
  isMarkupDocumentationCurrent(result: object): boolean;
  analyzeFiles(
    fileNames: readonly string[],
    options?: DiscoveryOperationOptions,
    pendingNames?: PreparedNames,
    /** Recheck this entire ordered resident if preparation requires enrichment. */
    onEnrichment?: readonly string[]
  ): Promise<readonly TemplateAnalysisResult[]>;
}

interface MarkupDocumentation {
  records: readonly ManifestClassDocumentation[];
  current(): boolean;
}

export function createTemplateAnalysisSession(
  registry: RegistrySession,
  options: TemplateAnalysisOptions = {}
): TemplateAnalysisSession {
  return new TemplateAnalysisSessionImpl(registry, options);
}

interface PreparedFile extends PreparedTemplates {
  fileName: string;
  components: readonly string[];
  expressions: ExpressionTypes | undefined;
}

const fileGroupSize = 4;

/** Settle the whole group under the same lease before dispatching more work. */
async function mapFiles<Input, Output>(
  inputs: readonly Input[],
  operation: (input: Input) => Promise<Output>
): Promise<Output[]> {
  const results: Output[] = [];
  for (let start = 0; start < inputs.length; start += fileGroupSize) {
    const group = inputs.slice(start, start + fileGroupSize);
    const completed = await settleAll(group.map(operation));
    results.push(...completed);
  }

  return results;
}

export class TemplateAnalysisSessionImpl implements ServerTemplateSession {
  private readonly htmlData?: HtmlVocabulary;
  private readonly selectPolicy: () => RulePolicy;
  private readonly selectLanguages: (() => TemplateLanguages) | undefined;
  private readonly published = new WeakSet<TemplateAnalysisResult>();
  private readonly registry: RegistrySession;
  private readonly documentationGuards = new WeakMap<object, () => boolean>();
  private readonly cache: TemplateDocumentsCache;
  private readonly results: CurrentResults;
  private readonly manifestDocumentation:
    ((fileName: string) => MarkupDocumentation | undefined) | undefined;

  constructor(
    registry: RegistrySession,
    options: TemplateAnalysisOptions,
    definitions: readonly RuleDefinition[] = builtins,
    selectPolicy?: () => RulePolicy,
    manifestDocumentation?: (
      fileName: string
    ) => MarkupDocumentation | undefined,
    selectLanguages?: () => TemplateLanguages
  ) {
    this.manifestDocumentation = manifestDocumentation;
    if (options.htmlData?.length)
      this.htmlData = new HtmlVocabulary(options.htmlData);
    if (selectPolicy) this.selectPolicy = selectPolicy;
    else {
      const policy = new RulePolicy(definitions, options);
      this.selectPolicy = () => policy;
    }
    this.registry = registry;
    this.results = new CurrentResults(registry);
    this.cache = new TemplateDocumentsCache(options);
    this.selectLanguages = selectLanguages;
  }

  current(): TemplateAnalysisResult | undefined {
    return this.results.last();
  }

  isMarkupDocumentationCurrent(result: object): boolean {
    return this.documentationGuards.get(result)?.() ?? true;
  }

  async projectEdits(
    result: TemplateAnalysisResult,
    document: EditableDocument,
    edits: readonly TemplateEdit[],
    options?: DiscoveryOperationOptions
  ): Promise<EditProjection> {
    if (options?.signal?.aborted) return {ok: false, reason: 'cancelled'};
    if (
      !this.published.has(result) ||
      !('elements' in document
        ? result.documents.includes(document)
        : result.cssDocuments.includes(document))
    )
      return {ok: false, reason: 'foreign'};

    const view = this.registry.current();
    if (
      !view ||
      view.project.id !== result.projectId ||
      view.snapshotId !== result.snapshotId ||
      view.generation !== result.generation
    )
      return {ok: false, reason: 'stale'};

    const batch = edits.map(({range, newText}) => ({
      range: {...range},
      newText,
    }));
    try {
      const projection = await contextFor(this.registry).read(
        view,
        async (access) => {
          const source = await readProgramSource(
            access.program,
            document.fileName
          );
          access.assertCurrent();
          return source && projectTemplateEdits(document, batch, source.text);
        }
      );

      if (options?.signal?.aborted) return {ok: false, reason: 'cancelled'};
      if (!projection || this.registry.current() !== view)
        return {ok: false, reason: 'stale'};
      return projection;
    } catch (error) {
      if (options?.signal?.aborted) return {ok: false, reason: 'cancelled'};
      if (this.registry.current() !== view) return {ok: false, reason: 'stale'};
      throw error;
    }
  }

  async analyzeFile(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<TemplateAnalysisResult> {
    return (await this.analyzeFiles([fileName], options))[0]!;
  }

  async analyzeFiles(
    fileNames: readonly string[],
    options?: DiscoveryOperationOptions,
    pendingNames?: PreparedNames,
    /** Recheck this entire ordered resident if preparation requires enrichment. */
    onEnrichment?: readonly string[]
  ): Promise<readonly TemplateAnalysisResult[]> {
    throwIfCancelled(options);
    let selection = [...fileNames];
    const expanded = onEnrichment && [...onEnrichment];
    if (!selection.length) {
      return Object.freeze([]);
    }

    const files = [...new Set(selection)];
    const all = expanded && new Set(expanded);
    if (all && files.some((file) => !all.has(file))) {
      throw new Error('Enrichment must retain the initial consumers.');
    }
    const context = contextFor(this.registry);
    // Standalone lazy admission can construct a new program. A server lease
    // already has a fixed scope, so check siblings only on actual demand.
    const initial = await this.admit(
      all && !context.supplied ? [...all] : files,
      options
    );
    throwIfCancelled(options);
    assertCurrentView(this.registry, initial);

    return context.read(initial, async (access) => {
      // Capture one policy inside the same lease used by preparation,
      // enrichment and all checks. Keep the document cache across switches.
      const policy = this.selectPolicy();
      const ensureCurrent = (view: RegistryView) => {
        throwIfCancelled(options);
        access.assertCurrent();
        assertCurrentView(this.registry, view);
      };

      const checksFor = (file: string, expressions?: ExpressionTypes) =>
        new BindingContext(
          access,
          initial.project.currentDirectory,
          file,
          options,
          expressions
        );

      let prepared = await mapFiles(files, (fileName) =>
        this.prepareFile(
          fileName,
          initial,
          checksFor(fileName),
          policy,
          options
        )
      );

      ensureCurrent(initial);
      const required = new Set<string>();
      for (const {components} of prepared) {
        for (const id of components) {
          required.add(id);
        }
      }

      let view = initial;
      if (required.size) {
        // A binding on a complete receiver already has its current owner and
        // checker. Drain those requests before changing the generation.
        if (
          pendingNames &&
          prepared.some((file) =>
            file.documents.some((document) =>
              document.elements.some((element) => {
                const owner =
                  !element.namespace && initial.byTagName(element.tagName);
                return (
                  owner &&
                  capabilityStatus(owner, AnalysisCapability.semantics) !==
                    'not-collected'
                );
              })
            )
          )
        ) {
          const close = await this.serveNames(
            pendingNames,
            prepared,
            initial,
            checksFor,
            ensureCurrent,
            options,
            true
          );
          await close();
          ensureCurrent(initial);
        }
        // A newly demanded receiver changes the resident generation.
        // Complete the preparation set before running even the first rule.
        if (expanded && all) {
          const prior = new Map(prepared.map((file) => [file.fileName, file]));
          selection = expanded;
          if (context.supplied && all.size > files.length) {
            await this.admit(
              [...all].filter((file) => !prior.has(file)),
              options
            );
            ensureCurrent(initial);
          }
          prepared = await mapFiles(
            [...all],
            async (file) =>
              prior.get(file) ??
              this.prepareFile(file, initial, checksFor(file), policy, options)
          );
          ensureCurrent(initial);
          for (const {components} of prepared)
            for (const id of components) required.add(id);
        }
        view = await (this.registry as LazyRegistrySession).enrich(
          [...required],
          forEnrichment(initial.generation, options)
        );

        ensureCurrent(view);
        if (
          view.snapshotId !== initial.snapshotId ||
          view.project.id !== initial.project.id ||
          view.generation <= initial.generation
        ) {
          throw new Error(
            'Template analysis was superseded by a newer registry view.'
          );
        }
      }

      const closeNames =
        pendingNames && initial === view
          ? await this.serveNames(
              pendingNames,
              prepared,
              view,
              checksFor,
              ensureCurrent,
              options
            )
          : undefined;
      let results: TemplateAnalysisResult[];
      try {
        results = await mapFiles(prepared, (file) => {
          const checks = checksFor(file.fileName, file.expressions);
          file.expressions = undefined;
          return this.checkFile(file, view, checks, policy, options);
        });
      } finally {
        if (closeNames) await closeNames();
      }

      const ordered =
        prepared.length === selection.length
          ? results
          : reorder(results, selection);

      ensureCurrent(view);
      this.cache.publish(view.snapshotId, prepared);
      for (const result of results) {
        this.published.add(result);
      }

      this.results.publish(view, ordered);
      return Object.freeze(ordered);
    });
  }

  /** A request may arrive during preparation or while a rule awaits TS7.
   * Keep the lease until every read settles, even if the batch was cancelled. */
  private async serveNames(
    subscribe: PreparedNames,
    files: readonly PreparedFile[],
    view: RegistryView,
    checksFor: (file: string) => BindingContext,
    ensureCurrent: (view: RegistryView) => void,
    options?: DiscoveryOperationOptions,
    beforeEnrichment = false
  ) {
    let active = true;
    const pending = new Set<Promise<void>>();
    const respond = async (request: PreparedNameRequest) => {
      ensureCurrent(view);
      const file = files.find((item) => item.fileName === request.fileName);
      const position =
        file && markupPosition(file, request.offset, 'completion');
      if (
        !position ||
        position.kind === 'value' ||
        (beforeEnrichment &&
          (position.kind !== 'binding' || !view.byTagName(position.tagName))) ||
        this.missingReceiver(view, position, 'completion')
      )
        return;

      const items = await this.withDocumentation(
        position,
        {
          checks: checksFor(request.fileName),
          view,
          registry: this.registry,
          options: currentSnapshotOnly(options),
        },
        completeMarkup,
        this.manifestDocumentation?.(request.fileName)
      );
      ensureCurrent(view);
      if (active && !request.signal.aborted) {
        countWork('preparedNames');
        request.deliver(deepFreeze(items), this.documentationGuards.get(items));
      }
    };
    let stop: (() => void) | undefined;
    async function close() {
      active = false;
      try {
        stop?.();
      } finally {
        if (pending.size) await Promise.allSettled(pending);
      }
    }
    try {
      stop = subscribe(
        bindAnalyzerWork((request) => {
          if (!active || request.signal.aborted) return;
          const task = respond(request);
          pending.add(task);
          // A failed name query still has the regular post-publication path.
          const settled = () => {
            pending.delete(task);
          };
          void task.then(settled, settled);
        })
      );
    } catch (error) {
      await close();
      throw error;
    }
    // Let requests already waiting on admission finish their checker calls
    // before rule traffic competes for the same transport. Later requests
    // may still join, but cannot extend this initial group.
    if (pending.size) await Promise.allSettled(pending);
    return close;
  }

  private async admit(
    files: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<RegistryView> {
    if (this.registry.eagerness === 'lazy') {
      return (this.registry as LazyRegistrySession).collectScope(files, {
        ...options,
        projectSourcesOnly: true,
      });
    }

    for (const file of files) {
      throwIfCancelled(options);
      if (!(await this.registry.validateProjectSourceFile(file, options))) {
        throw new Error('Template analysis requires a project source file.');
      }
    }

    return this.registry.collect(options);
  }

  private async prepareFile(
    fileName: string,
    view: RegistryView,
    checks: BindingContext,
    policy: RulePolicy,
    options?: DiscoveryOperationOptions
  ): Promise<PreparedFile> {
    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    countWork('templateFiles');
    const records = await this.registry.extractTaggedTemplates(
      fileName,
      options
    );
    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    countWork('templates', records.length);
    const parsed = await this.cache.prepare(
      records,
      checks,
      this.selectLanguages?.()
    );
    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    let components: string[] = [];
    if (this.registry.eagerness === 'lazy') {
      const source = policy.needs('configurations')
        ? await checks.source()
        : undefined;
      checks.assertCurrent();
      assertCurrentView(this.registry, view);
      components = requiredComponentIds(
        view,
        parsed.documents,
        parsed.cssDocuments,
        policy,
        source && mayConfigureMembers(source) ? source.fileName : undefined
      );
    }

    return {
      fileName,
      components,
      expressions: checks.preparedExpressions(),
      ...parsed,
    };
  }

  private async checkFile(
    {fileName, documents, cssDocuments}: PreparedFile,
    view: RegistryView,
    checks: BindingContext,
    policy: RulePolicy,
    options?: DiscoveryOperationOptions
  ): Promise<TemplateAnalysisResult> {
    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    const issues = documents.flatMap((doc) => [...doc.issues]);
    for (const style of cssDocuments) {
      issues.push(...style.issues);
    }

    checkConsumer(fileName);
    const diagnostics = await runRules(
      policy,
      {
        fileName,
        view,
        registry: this.registry,
        checks,
        documents,
        cssDocuments,
        options: currentSnapshotOnly(options),
        htmlData: this.htmlData,
      },
      issues
    );

    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    issues.sort(
      (a, b) =>
        (a.range?.start ?? 0) - (b.range?.start ?? 0) ||
        a.code.localeCompare(b.code)
    );

    return deepFreeze({
      projectId: view.project.id,
      snapshotId: view.snapshotId,
      generation: view.generation,
      fileName,
      diagnostics,
      issues,
      documents,
      cssDocuments,
    });
  }

  private analysisForFile(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<TemplateAnalysisResult> {
    throwIfCancelled(options);
    const current = this.results.get(fileName);
    if (current) {
      countWork('cacheHits');
      return Promise.resolve(current);
    }
    return this.analyzeFile(fileName, options);
  }

  async complete(
    fileName: string,
    offset: number,
    options?: DiscoveryOperationOptions
  ) {
    return (
      (await this.query(
        fileName,
        offset,
        options,
        completeMarkup,
        'completion',
        async (document, offset, {view, checks, manifestDocumentation}) => {
          const source = await checks.source();
          const {completeCss} = await import('./css-service.js');
          return source
            ? completeCss(
                document,
                offset,
                view,
                source.text,
                manifestDocumentation
              )
            : [];
        }
      )) ?? []
    );
  }

  hover(fileName: string, offset: number, options?: DiscoveryOperationOptions) {
    return this.query(
      fileName,
      offset,
      options,
      markupHover,
      'hover',
      async (document, position, {view}) => {
        const {hoverCss} = await import('./css-service.js');
        return hoverCss(document, position, view);
      }
    );
  }

  definition(
    fileName: string,
    offset: number,
    options?: DiscoveryOperationOptions
  ) {
    return this.query(
      fileName,
      offset,
      options,
      markupDefinition,
      'definition',
      async (document, position, {view}) => {
        const {definitionCss} = await import('./css-service.js');
        return definitionCss(document, position, view);
      }
    );
  }

  async documentColors(fileName: string, options?: DiscoveryOperationOptions) {
    const result = await this.analysisForFile(fileName, options);
    throwIfCancelled(options);
    const view = assertAnalysisView(this.registry, result);
    if (!result.cssDocuments.length) return [];
    const {documentCssColors} = await import('./css-service.js');
    const colors = result.cssDocuments.flatMap(documentCssColors);
    throwIfCancelled(options);
    assertCurrentView(this.registry, view);
    return deepFreeze(colors);
  }

  async colorPresentations(
    fileName: string,
    range: SourceRange,
    color: CssColor,
    options?: DiscoveryOperationOptions
  ) {
    const result = await this.analysisForFile(fileName, options);
    const view = assertAnalysisView(this.registry, result);
    throwIfCancelled(options);
    const document = result.cssDocuments.findLast(
      (item) =>
        item.sourceRange.start <= range.start &&
        range.end <= item.sourceRange.end
    );
    if (!document) return [];
    const {cssColorPresentations} = await import('./css-service.js');
    const presentations = await contextFor(this.registry).read(
      view,
      async (access) => {
        const source = await readProgramSource(access.program, fileName);
        access.assertCurrent();
        return source
          ? cssColorPresentations(document, source.text, range, color)
          : [];
      }
    );
    throwIfCancelled(options);
    assertCurrentView(this.registry, view);
    return deepFreeze(presentations);
  }

  private async enrichView(
    view: RegistryView,
    ids: readonly string[],
    options?: DiscoveryOperationOptions
  ) {
    if (!ids.length || this.registry.eagerness !== 'lazy') return view;
    const enriched = await (this.registry as LazyRegistrySession).enrich(
      ids,
      forEnrichment(view.generation, options)
    );
    throwIfCancelled(options);
    if (
      enriched.project.id !== view.project.id ||
      enriched.snapshotId !== view.snapshotId ||
      this.registry.current() !== enriched
    ) {
      throw new Error('Template feature was superseded during enrichment.');
    }
    return enriched;
  }

  private missingReceiver(
    view: RegistryView,
    position: MarkupPosition,
    mode: 'completion' | 'hover' | 'definition',
    documentation?: MarkupDocumentation
  ) {
    if (position.namespace && position.kind !== 'value') {
      return;
    }

    const tag =
      position.kind === 'value' && position.name === 'slot'
        ? position.parent
        : position.tagName;
    const receiver = tag ? view.byTagName(tag) : undefined;
    if (
      !receiver ||
      this.registry.eagerness !== 'lazy' ||
      capabilityStatus(receiver, AnalysisCapability.semantics) !==
        'not-collected'
    )
      return;
    if (
      position.kind !== 'tag' ||
      (mode === 'definition' && !receiver.declarationEvidence.identifierRange)
    )
      return receiver.declarationEvidence.id;
    if (
      mode === 'hover' &&
      tag &&
      documentation &&
      documentation.records.some(
        (entry) => entry.reexports?.length && entry.tags.includes(tag)
      ) &&
      !evidence(view).conflicts.has(tag) &&
      componentEntry(view, documentation.records, tag)?.source !== 'mixed'
    )
      return receiver.declarationEvidence.id;
    return undefined;
  }

  private async query<T extends object | undefined>(
    fileName: string,
    offset: number,
    options: DiscoveryOperationOptions | undefined,
    operation: (
      position: MarkupPosition,
      input: SemanticInput
    ) => T | Promise<T>,
    mode: 'completion' | 'hover' | 'definition',
    cssOperation: (
      document: CssTemplateDocument,
      offset: number,
      input: SemanticInput
    ) => T | Promise<T>
  ): Promise<T | undefined> {
    countWork('queries');
    const result = await this.analysisForFile(fileName, options);
    throwIfCancelled(options);
    let view = assertAnalysisView(this.registry, result);
    const style = result.cssDocuments.findLast(
      (document) =>
        document.sourceRange.start <= offset &&
        offset <= document.sourceRange.end
    );
    const position = markupPosition(result, offset, mode);
    let styleOffset: number | undefined;
    if (style) {
      const {cssOffset} = await import('./css-service.js');
      styleOffset = cssOffset(style, offset);
      if (styleOffset !== undefined && this.registry.eagerness === 'lazy') {
        view = await this.enrichView(
          view,
          cssComponentIds(view, templateCssSelectors(style)),
          options
        );
      }
    }
    if ((!style || styleOffset === undefined) && !position) return;
    const documentation =
      mode === 'definition'
        ? undefined
        : this.manifestDocumentation?.(fileName);
    const missing =
      position && this.missingReceiver(view, position, mode, documentation);
    if (missing) view = await this.enrichView(view, [missing], options);

    const value = await contextFor(this.registry).read(view, async (access) => {
      const checks = new BindingContext(
        access,
        view.project.currentDirectory,
        fileName,
        options
      );
      const input = {
        checks,
        view,
        registry: this.registry,
        options: currentSnapshotOnly(options),
      };
      const answer =
        style && styleOffset !== undefined
          ? await this.withDocumentation(
              styleOffset,
              input,
              (at, context) => cssOperation(style, at, context),
              documentation
            )
          : await this.withDocumentation(
              position!,
              input,
              operation,
              documentation
            );
      checks.assertCurrent();
      return answer;
    });
    throwIfCancelled(options);
    if (this.registry.current() !== view) {
      throw new Error('Template feature was superseded.');
    }
    return deepFreeze(value);
  }

  private async withDocumentation<T extends object | undefined, P>(
    position: P,
    input: SemanticInput,
    operation: (position: P, input: SemanticInput) => T | Promise<T>,
    documentation: MarkupDocumentation | undefined
  ): Promise<T> {
    if (!documentation?.current()) return operation(position, input);
    const checksEvents = this.selectPolicy().active.some(
      ({id}) => id === 'no-unknown-event'
    );
    const result = await operation(position, {
      ...input,
      manifestDocumentation: documentation.records,
      ...(checksEvents && {
        rejectsDocumentedEvent: (targets, tag, name) =>
          targets.isUnknownEvent(tag, name, this.htmlData),
      }),
    });
    if (!documentation.current()) return operation(position, input);
    if (result)
      this.documentationGuards.set(result, () => documentation.current());
    return result;
  }

  async completeProperties(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<readonly PropertyCompletionItem[]> {
    countWork('queries');
    const result = await this.analysisForFile(fileName, options);
    throwIfCancelled(options);
    let view = assertAnalysisView(this.registry, result);
    const target = completionTarget(result, position);
    const component = target && view.byTagName(target.tagName);
    if (!component || !target) return [];

    if (
      this.registry.eagerness === 'lazy' &&
      capabilityStatus(component, AnalysisCapability.semantics) !== 'complete'
    ) {
      const enrichedView = await (this.registry as LazyRegistrySession).enrich(
        [component.declarationEvidence.id],
        forEnrichment(view.generation, options)
      );
      throwIfCancelled(options);
      if (
        enrichedView.project.id !== view.project.id ||
        enrichedView.snapshotId !== view.snapshotId
      ) {
        throw new Error(
          'Template analysis was superseded by a newer registry view.'
        );
      }
      assertCurrentView(this.registry, enrichedView);
      view = enrichedView;
    }

    const enriched =
      view.byTagName(component.declaration.tagName ?? '') ??
      view.byDeclarationId(component.declarationEvidence.id) ??
      component;
    const existing = new Set(
      target.attributeNames
        .filter((name) => name.startsWith('.'))
        .map((name) => name.slice(1))
    );
    for (const binding of target.document.bindings) {
      if (
        binding.kind === 'property' &&
        binding.elementId === target.elementId &&
        binding.name
      ) {
        existing.add(binding.name);
      }
    }
    const members = (enriched.declaration.members ?? []).filter(
      (member) =>
        member.kind === 'field' &&
        !member.readonly &&
        !existing.has(member.name)
    );
    const items = await settleAll(
      members.map(async (member): Promise<PropertyCompletionItem> => {
        const type = await this.registry.memberType(
          enriched.declarationEvidence.id,
          member.name,
          currentSnapshotOnly(options)
        );
        return {
          name: member.name,
          ...(member.description ? {documentation: member.description} : {}),
          ...(type ? {typeText: type.text} : {}),
        };
      })
    );
    const compare = bindingOrder(enriched, '.');
    items.sort((first, second) => compare(first.name, second.name));
    throwIfCancelled(options);
    assertCurrentView(this.registry, view);
    return deepFreeze(items);
  }

  async hoverProperty(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<PropertyHover | undefined> {
    const result = await this.analysisForFile(fileName, options);
    throwIfCancelled(options);
    const binding = propertyBindingAt(result, position);
    const view = assertAnalysisView(this.registry, result);
    const component = binding
      ? view.byTagName(binding.elementTagName ?? '')
      : undefined;
    const member =
      component && binding?.name
        ? findProperty(component, binding.name)
        : undefined;
    if (!component || !binding?.name || !binding.nameRange || !member) {
      return undefined;
    }

    const type = await this.registry.memberType(
      component.declarationEvidence.id,
      binding.name,
      currentSnapshotOnly(options)
    );
    throwIfCancelled(options);
    assertCurrentView(this.registry, view);
    if (!type) return undefined;
    return deepFreeze({
      name: binding.name,
      range: binding.nameRange,
      typeText: type.text,
      ...(member.description ? {documentation: member.description} : {}),
    });
  }

  async definitionProperty(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<PropertyDefinition | undefined> {
    const result = await this.analysisForFile(fileName, options);
    throwIfCancelled(options);
    const binding = propertyBindingAt(result, position);
    const view = assertAnalysisView(this.registry, result);
    const component = binding
      ? view.byTagName(binding.elementTagName ?? '')
      : undefined;
    if (!component || !binding?.nameRange || !binding.name) {
      return undefined;
    }
    const target = memberDeclaration(component, binding.name);
    if (!target) return undefined;
    assertCurrentView(this.registry, view);
    return deepFreeze({originRange: binding.nameRange, target});
  }
}

function completionTarget(
  result: TemplateAnalysisResult,
  position: number
):
  | {
      document: LitTemplateDocument;
      tagName: string;
      attributeNames: readonly string[];
      elementId?: string;
    }
  | undefined {
  for (const document of result.documents) {
    if (
      document.hasStaticValueUncertainty ||
      document.issues.some((issue) => issue.code === 'cooked-text-unavailable')
    )
      continue;

    const mapped = mapSourcePosition(document.mappings, position);
    const previous = mapped
      ? undefined
      : mapSourcePosition(document.mappings, position - 1);
    const virtualPosition =
      mapped?.virtualPosition ??
      (previous?.virtualPosition === undefined
        ? undefined
        : previous.virtualPosition + 1);
    if (virtualPosition === undefined) continue;

    const startTag = scanHtmlPropertyName(
      document.virtualText,
      virtualPosition,
      document.elements
    );
    if (!startTag) continue;
    const element = document.elements.find(
      (candidate) => candidate.startTagRange.start === startTag.startTagStart
    );
    if (
      element?.namespace ||
      (!element && svgChildContext(document, startTag.startTagStart))
    ) {
      return;
    }

    return {
      document,
      tagName: element?.tagName ?? startTag.tagName.toLowerCase(),
      attributeNames: startTag.attributeNames,
      ...(element ? {elementId: element.elementId} : {}),
    };
  }
  return undefined;
}

function propertyBindingAt(
  result: TemplateAnalysisResult,
  position: number
): LitBindingRecord | undefined {
  for (const document of result.documents) {
    if (document.hasStaticValueUncertainty) continue;

    const binding = document.bindings.find(
      (candidate) =>
        !candidate.namespace &&
        candidate.kind === 'property' &&
        candidate.shape !== 'unknown' &&
        candidate.nameRange &&
        candidate.nameRange.start <= position &&
        position < candidate.nameRange.end
    );
    if (binding) return binding;
  }
  return undefined;
}

function requiredComponentIds(
  view: RegistryView,
  documents: readonly LitTemplateDocument[],
  cssDocuments: readonly CssTemplateDocument[],
  policy: RulePolicy,
  configurationFile: string | undefined
): string[] {
  const ids = new Set<string>();
  if (configurationFile) {
    for (const record of declarationsIn(view, configurationFile)) {
      if (
        capabilityStatus(record, AnalysisCapability.attributes) ===
        'not-collected'
      )
        ids.add(record.declarationEvidence.id);
    }
  }
  for (const document of documents) {
    if (document.hasStaticValueUncertainty) continue;
    const tags = new Set<string>();
    for (const binding of document.bindings) {
      if (
        !binding.namespace &&
        binding.nameRange &&
        binding.elementTagName &&
        (binding.kind === 'property' ||
          binding.kind === 'boolean-attribute' ||
          binding.kind === 'attribute' ||
          (binding.kind === 'event-listener' && policy.needs('events')))
      )
        tags.add(binding.elementTagName);
    }
    if (policy.needs('slots')) {
      for (const element of document.elements) {
        if (!element.namespace) {
          tags.add(element.tagName);
        }
      }
    }

    for (const tag of tags) {
      const component = view.byTagName(tag);
      if (
        component &&
        capabilityStatus(component, AnalysisCapability.semantics) ===
          'not-collected'
      )
        ids.add(component.declarationEvidence.id);
    }
  }
  if (
    cssDocuments.length &&
    policy.active.some(({id}) => id === 'no-invalid-css')
  ) {
    for (const style of cssDocuments) {
      for (const id of cssComponentIds(view, templateCssSelectors(style), true))
        ids.add(id);
    }
  }
  return [...ids];
}

function reorder(results: TemplateAnalysisResult[], selection: string[]) {
  const byName = new Map(results.map((result) => [result.fileName, result]));
  return selection.map((file) => byName.get(file)!);
}

function throwIfCancelled(options?: DiscoveryOperationOptions): void {
  options?.signal?.throwIfAborted();
}

function assertAnalysisView(
  registry: RegistrySession,
  result: TemplateAnalysisResult
): RegistryView {
  const current = registry.current();
  if (
    !current ||
    current.project.id !== result.projectId ||
    current.snapshotId !== result.snapshotId ||
    current.generation !== result.generation
  ) {
    throw new Error(
      'Template analysis was superseded by a newer registry view.'
    );
  }
  return current;
}

function assertCurrentView(
  registry: RegistrySession,
  captured: RegistryView
): void {
  const current = registry.current();
  if (
    !current ||
    current.project.id !== captured.project.id ||
    current.snapshotId !== captured.snapshotId ||
    current.generation !== captured.generation
  ) {
    throw new Error(
      'Template analysis was superseded by a newer registry view.'
    );
  }
}
