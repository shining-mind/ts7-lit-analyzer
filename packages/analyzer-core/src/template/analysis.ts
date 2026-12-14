import {contextFor} from '../project-context.js';
import {BindingContext, settleAll} from './binding-context.js';
import {RulePolicy, type RuleDefinition} from './rules/policy.js';
import {evidence} from './rules/evidence.js';
import {builtins} from './rules/builtins.js';
import {prepareFindings} from './rules/analysis.js';
import {AnalysisCapability} from '@ts7-lit-analyzer/cem-analyzer-ts7';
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
  /** Map one virtual batch to original UTF-16 ranges without changing the source. */
  projectEdits(
    result: TemplateAnalysisResult,
    document: EditableDocument,
    edits: readonly TemplateEdit[],
    options?: DiscoveryOperationOptions
  ): Promise<EditProjection>;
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

export class TemplateAnalysisSessionImpl implements TemplateAnalysisSession {
  private readonly policy: RulePolicy;
  private readonly published = new WeakSet<TemplateAnalysisResult>();
  private readonly registry: RegistrySession;
  private readonly cache: TemplateDocumentsCache;
  private currentResult: TemplateAnalysisResult | undefined;

  constructor(
    registry: RegistrySession,
    options: TemplateAnalysisOptions,
    definitions: readonly RuleDefinition[] = builtins
  ) {
    this.policy = new RulePolicy(definitions, options);
    this.registry = registry;
    this.cache = new TemplateDocumentsCache(options);
  }

  current(): TemplateAnalysisResult | undefined {
    return this.currentResult;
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
    throwIfCancelled(options);
    if (
      this.registry.eagerness !== 'lazy' &&
      !(await this.registry.validateProjectSourceFile(fileName, options))
    ) {
      throw new Error('Template analysis requires a project source file.');
    }
    let view: RegistryView;
    if (this.registry.eagerness === 'lazy') {
      view = await (this.registry as LazyRegistrySession).collectScope(
        [fileName],
        {...options, projectSourcesOnly: true}
      );
    } else {
      view = await this.registry.collect(options);
    }
    throwIfCancelled(options);
    assertCurrentView(this.registry, view);
    return contextFor(this.registry).read(view, (access) => {
      const checks = new BindingContext(
        access,
        view.project.currentDirectory,
        fileName,
        options
      );
      return this.analyzeSnapshot(fileName, view, checks, options);
    });
  }

  private async analyzeSnapshot(
    fileName: string,
    view: RegistryView,
    checks: BindingContext,
    options?: DiscoveryOperationOptions
  ): Promise<TemplateAnalysisResult> {
    const records = await this.registry.extractTaggedTemplates(
      fileName,
      options
    );
    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    const {documents, cssDocuments, pendingDocuments} =
      await this.cache.prepare(records, checks);

    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    const declarationSource = await checks.source();
    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    const requiredComponents = requiredComponentIds(
      view,
      documents,
      this.policy,
      declarationSource
    );
    if (this.registry.eagerness === 'lazy' && requiredComponents.length > 0) {
      view = await (this.registry as LazyRegistrySession).enrich(
        requiredComponents,
        options
      );
    }
    checks.assertCurrent();
    assertCurrentView(this.registry, view);

    const issues = documents.flatMap((doc) => [...doc.issues]);
    for (const style of cssDocuments) issues.push(...style.issues);
    const diagnostics = await this.policy.run(
      {fileName, view, registry: this.registry, checks, documents, options},
      issues,
      prepareFindings
    );
    issues.sort(
      (a, b) =>
        (a.range?.start ?? 0) - (b.range?.start ?? 0) ||
        a.code.localeCompare(b.code)
    );
    checks.assertCurrent();
    assertCurrentView(this.registry, view);
    this.cache.publish(view.snapshotId, pendingDocuments);
    const result = deepFreeze({
      projectId: view.project.id,
      snapshotId: view.snapshotId,
      generation: view.generation,
      fileName,
      diagnostics,
      issues,
      documents,
      cssDocuments,
    });
    this.published.add(result);
    this.currentResult = result;
    return result;
  }

  private analysisForFile(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<TemplateAnalysisResult> {
    throwIfCancelled(options);
    const current = this.currentResult;
    const view = this.registry.current();
    if (
      current?.fileName === fileName &&
      view?.project.id === current.projectId &&
      view.snapshotId === current.snapshotId &&
      view.generation === current.generation
    ) {
      return Promise.resolve(current);
    }
    return this.analyzeFile(fileName, options);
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
        options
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
    (policy.enabled('no-invalid-attribute-name') ||
      policy.enabled('no-incompatible-property-type') ||
      policy.enabled('no-property-visibility-mismatch'))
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
          (binding.kind === 'event-listener' &&
            policy.enabled('no-unknown-event')))
      )
        tags.add(binding.elementTagName);
    }
    if (policy.enabled('no-unknown-slot'))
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
