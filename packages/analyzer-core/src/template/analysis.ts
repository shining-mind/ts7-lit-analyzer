import {markupDefinition, type MarkupDefinition} from './markup-definition.js';
import {markupPosition, type MarkupPosition} from './markup-position.js';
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
import {evidence} from './semantics/evidence.js';
import {builtins} from './rules/builtins.js';
import {runRules} from './rule-engine/runner.js';
import {AnalysisCapability} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {forEnrichment} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {
  AnalysisIssue,
  DeclarationEvidence,
  DiscoveryOperationOptions,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';

import type {AnalyzerDiagnostic, SourceRange} from '../contracts.js';
import type {LazyRegistrySession, RegistrySession} from '../session.js';
import {
  capabilityStatus,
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

export class TemplateAnalysisSessionImpl implements TemplateAnalysisSession {
  private readonly htmlData?: HtmlVocabulary;
  private readonly policy: RulePolicy;
  private readonly published = new WeakSet<TemplateAnalysisResult>();
  private readonly registry: RegistrySession;
  private readonly cache: TemplateDocumentsCache;
  private readonly results: CurrentResults;

  constructor(
    registry: RegistrySession,
    options: TemplateAnalysisOptions,
    definitions: readonly RuleDefinition[] = builtins
  ) {
    if (options.htmlData?.length)
      this.htmlData = new HtmlVocabulary(options.htmlData);
    this.policy = new RulePolicy(definitions, options);
    this.registry = registry;
    this.results = new CurrentResults(registry);
    this.cache = new TemplateDocumentsCache(options);
  }

  current(): TemplateAnalysisResult | undefined {
    return this.results.last();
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
          const source = await access.program.getSourceFile(document.fileName);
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
    options?: DiscoveryOperationOptions
  ): Promise<readonly TemplateAnalysisResult[]> {
    throwIfCancelled(options);
    const selection = [...fileNames];
    if (!selection.length) {
      return Object.freeze([]);
    }

    const files = [...new Set(selection)];
    const initial = await this.admit(files, options);
    throwIfCancelled(options);
    assertCurrentView(this.registry, initial);

    return contextFor(this.registry).read(initial, async (access) => {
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

      const prepared = await mapFiles(files, (fileName) =>
        this.prepareFile(fileName, initial, checksFor(fileName), options)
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

      const results = await mapFiles(prepared, (file) => {
        const checks = checksFor(file.fileName, file.expressions);
        file.expressions = undefined;
        return this.checkFile(file, view, checks, options);
      });

      const ordered =
        files.length === selection.length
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
    options?: DiscoveryOperationOptions
  ): Promise<PreparedFile> {
    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    const records = await this.registry.extractTaggedTemplates(
      fileName,
      options
    );
    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    const parsed = await this.cache.prepare(records, checks);
    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    let components: string[] = [];
    if (this.registry.eagerness === 'lazy') {
      const source = this.policy.needs('configurations')
        ? await checks.source()
        : undefined;
      checks.assertCurrent();
      assertCurrentView(this.registry, view);
      components = requiredComponentIds(
        view,
        parsed.documents,
        this.policy,
        source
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
    options?: DiscoveryOperationOptions
  ): Promise<TemplateAnalysisResult> {
    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    const issues = documents.flatMap((doc) => [...doc.issues]);
    for (const style of cssDocuments) {
      issues.push(...style.issues);
    }

    const diagnostics = await runRules(
      this.policy,
      {
        fileName,
        view,
        registry: this.registry,
        checks,
        documents,
        options,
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
        'completion'
      )) ?? []
    );
  }

  hover(fileName: string, offset: number, options?: DiscoveryOperationOptions) {
    return this.query(fileName, offset, options, markupHover);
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
      'definition'
    );
  }

  private async query<T>(
    fileName: string,
    offset: number,
    options: DiscoveryOperationOptions | undefined,
    operation: (
      position: MarkupPosition,
      input: SemanticInput
    ) => T | Promise<T>,
    mode: 'completion' | 'hover' | 'definition' = 'hover'
  ): Promise<T | undefined> {
    const result = await this.analysisForFile(fileName, options);
    throwIfCancelled(options);
    let view = assertAnalysisView(this.registry, result);
    const position = markupPosition(result, offset, mode);
    if (!position) {
      return;
    }
    const tag =
      position.kind === 'value' && position.name === 'slot'
        ? position.parent
        : position.tagName;
    const receiver = tag ? view.byTagName(tag) : undefined;
    if (
      receiver &&
      (position.kind !== 'tag' ||
        (mode === 'definition' &&
          !receiver.declarationEvidence.identifierRange)) &&
      this.registry.eagerness === 'lazy' &&
      capabilityStatus(receiver, AnalysisCapability.semantics) ===
        'not-collected'
    ) {
      const enriched = await (this.registry as LazyRegistrySession).enrich(
        [receiver.declarationEvidence.id],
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
      view = enriched;
    }

    const value = await contextFor(this.registry).read(view, async (access) => {
      const checks = new BindingContext(
        access,
        view.project.currentDirectory,
        fileName,
        options
      );
      const answer = await operation(position, {
        checks,
        view,
        registry: this.registry,
        options,
      });
      checks.assertCurrent();
      return answer;
    });
    throwIfCancelled(options);
    if (this.registry.current() !== view) {
      throw new Error('Template feature was superseded.');
    }
    return deepFreeze(value);
  }

  async completeProperties(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<readonly PropertyCompletionItem[]> {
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
          options
        );
        return {
          name: member.name,
          ...(member.description ? {documentation: member.description} : {}),
          ...(type ? {typeText: type.text} : {}),
        };
      })
    );
    items.sort((first, second) => first.name.localeCompare(second.name));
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
      options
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
      virtualPosition
    );
    if (!startTag) continue;

    const element = document.elements.find(
      (candidate) => candidate.startTagRange.start === startTag.startTagStart
    );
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
  policy: RulePolicy,
  source: {fileName: string; text: string} | undefined
): string[] {
  const ids = new Set<string>();
  if (
    source &&
    /properties|@|__decorate/.test(source.text) &&
    policy.needs('configurations')
  ) {
    for (const record of evidence(view).byFile.get(source.fileName) ?? []) {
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
        binding.nameRange &&
        binding.elementTagName &&
        (binding.kind === 'property' ||
          binding.kind === 'boolean-attribute' ||
          binding.kind === 'attribute' ||
          (binding.kind === 'event-listener' && policy.needs('events')))
      )
        tags.add(binding.elementTagName);
    }
    if (policy.needs('slots'))
      for (const element of document.elements) tags.add(element.tagName);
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
