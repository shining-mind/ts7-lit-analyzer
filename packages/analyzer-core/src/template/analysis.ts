import {AnalysisCapability} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import type {
  AnalysisIssue,
  DeclarationEvidence,
  DiscoveryOperationOptions,
  SemanticReference,
  TaggedTemplateRecord,
  TemplateBindingSemantics,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';

import type {AnalyzerDiagnostic, SourceRange} from '../contracts.js';
import type {LazyRegistrySession, RegistrySession} from '../session.js';
import {
  capabilityStatus,
  findProperty,
  memberDeclaration,
  resolveAttribute,
  type RegistryView,
} from '../registry.js';
import {deepFreeze} from './deep-freeze.js';
import {scanHtmlPropertyName} from './html-scanner.js';
import {
  parseLitTemplate,
  type LitBindingRecord,
  type LitTemplateDocument,
} from './lit-document.js';
import {mapSourcePosition} from './source-map.js';

type ExpressionReferenceCache = Map<
  string,
  Promise<SemanticReference | undefined>
>;

export interface TemplateAnalysisResult {
  projectId: string;
  snapshotId: string;
  generation: number;
  fileName: string;
  diagnostics: readonly AnalyzerDiagnostic[];
  issues: readonly AnalysisIssue[];
  documents: readonly LitTemplateDocument[];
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

export interface TemplateAnalysisOptions {
  retentionBound?: number;
}

export function createTemplateAnalysisSession(
  registry: RegistrySession,
  options: TemplateAnalysisOptions = {}
): TemplateAnalysisSession {
  return new TemplateAnalysisSessionImpl(registry, options);
}

interface DocumentHistoryEntry {
  snapshotId: string;
  document: LitTemplateDocument;
}

class TemplateAnalysisSessionImpl implements TemplateAnalysisSession {
  private readonly registry: RegistrySession;
  private readonly litSemantics: TemplateBindingSemantics;
  private readonly retentionBound: number;
  private readonly documentHistory = new Map<string, DocumentHistoryEntry>();
  private retainedSnapshotIds: string[] = [];
  private currentResult: TemplateAnalysisResult | undefined;

  constructor(registry: RegistrySession, options: TemplateAnalysisOptions) {
    const retentionBound = options.retentionBound ?? 1;
    if (!Number.isInteger(retentionBound) || retentionBound < 0) {
      throw new Error('retentionBound must be a non-negative integer.');
    }
    this.registry = registry;
    this.litSemantics = registry.getTemplateBindingSemantics('lit');
    this.retentionBound = retentionBound;
  }

  current(): TemplateAnalysisResult | undefined {
    return this.currentResult;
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
    const extractionView = view;
    const records = await this.registry.extractTaggedTemplates(
      fileName,
      options
    );
    const expressionReferences: ExpressionReferenceCache = new Map();
    const documents: LitTemplateDocument[] = [];
    const pendingDocuments = new Map<string, LitTemplateDocument>();

    for (const record of records) {
      const kind = litTemplateKind(record.tag.declaration);
      if (!kind) continue;
      const uncertainExpressionIndexes: number[] = [];

      if (kind === 'static-html') {
        await Promise.all(
          record.expressions.map(async (expression, index) => {
            const reference = await this.expressionReference(
              fileName,
              expression.range,
              expressionReferences,
              options
            );
            if (
              !reference ||
              (await this.litSemantics.mayBeStaticValue(reference, options))
            ) {
              uncertainExpressionIndexes.push(index);
            }
          })
        );
      }
      documents.push(
        this.documentFor(record, uncertainExpressionIndexes, pendingDocuments)
      );
    }

    const requiredComponents = requiredComponentIds(view, documents);
    if (this.registry.eagerness === 'lazy' && requiredComponents.length > 0) {
      view = await (this.registry as LazyRegistrySession).enrich(
        requiredComponents,
        options
      );
    }
    if (view.snapshotId !== extractionView.snapshotId) {
      throw new Error(
        'Template analysis was superseded by a newer registry view.'
      );
    }
    throwIfCancelled(options);

    const diagnostics: AnalyzerDiagnostic[] = [];
    const issues = documents.flatMap((document) => [...document.issues]);
    addUnsupportedBindingIssues(fileName, documents, issues);
    await Promise.all(
      documents.flatMap((document) =>
        document.bindings.map(async (binding) => {
          if (binding.kind === 'property') {
            await this.checkPropertyBinding(
              fileName,
              view,
              binding,
              diagnostics,
              issues,
              expressionReferences,
              options
            );
          } else if (binding.kind === 'boolean-attribute') {
            await this.checkBooleanBinding(
              fileName,
              view,
              binding,
              diagnostics,
              issues,
              expressionReferences,
              options
            );
          } else if (binding.kind === 'event-listener') {
            await this.checkEventBinding(
              fileName,
              binding,
              diagnostics,
              issues,
              expressionReferences,
              options
            );
          }
        })
      )
    );

    throwIfCancelled(options);
    assertCurrentView(this.registry, view);
    this.publishDocuments(view.snapshotId, pendingDocuments);
    diagnostics.sort(
      (first, second) =>
        first.range.start - second.range.start ||
        first.source.localeCompare(second.source)
    );
    const result = deepFreeze({
      projectId: view.project.id,
      snapshotId: view.snapshotId,
      generation: view.generation,
      fileName,
      diagnostics,
      issues,
      documents,
    });
    this.currentResult = result;
    return result;
  }

  private documentFor(
    record: TaggedTemplateRecord,
    uncertainExpressionIndexes: readonly number[],
    pendingDocuments: Map<string, LitTemplateDocument>
  ): LitTemplateDocument {
    const fingerprint = JSON.stringify(
      {
        record,
        uncertainExpressionIndexes: [...uncertainExpressionIndexes].sort(
          (first, second) => first - second
        ),
      },
      (key, value) =>
        key === 'projectId' || key === 'snapshotId' ? undefined : value
    );
    const key = `${record.fileName}:${fingerprint}`;
    const cached =
      this.documentHistory.get(key)?.document ?? pendingDocuments.get(key);
    if (cached) {
      pendingDocuments.set(key, cached);
      return cached;
    }

    const document = parseLitTemplate(record, {uncertainExpressionIndexes});
    pendingDocuments.set(key, document);
    return document;
  }

  private publishDocuments(
    snapshotId: string,
    pendingDocuments: Map<string, LitTemplateDocument>
  ): void {
    this.retainedSnapshotIds = [
      snapshotId,
      ...this.retainedSnapshotIds.filter((id) => id !== snapshotId),
    ].slice(0, this.retentionBound + 1);
    for (const [key, document] of pendingDocuments) {
      this.documentHistory.set(key, {snapshotId, document});
    }
    for (const [key, entry] of this.documentHistory) {
      if (!this.retainedSnapshotIds.includes(entry.snapshotId)) {
        this.documentHistory.delete(key);
      }
    }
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
      view?.snapshotId === current.snapshotId &&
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
      if (enrichedView.snapshotId !== view.snapshotId) {
        throw new Error(
          'Template analysis was superseded by a newer registry view.'
        );
      }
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
    const items = await Promise.all(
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

  private async checkPropertyBinding(
    fileName: string,
    view: RegistryView,
    binding: LitBindingRecord,
    diagnostics: AnalyzerDiagnostic[],
    issues: AnalysisIssue[],
    references: ExpressionReferenceCache,
    options?: DiscoveryOperationOptions
  ): Promise<void> {
    if (
      binding.shape !== 'expression-only' ||
      !binding.name ||
      !binding.nameRange ||
      !binding.expressionRanges[0]
    ) {
      return;
    }

    const component = view.byTagName(binding.elementTagName ?? '');
    if (!component) {
      issues.push(
        issue(
          'unknown-template-component',
          `Component '${binding.elementTagName}' is not present in the registry.`,
          fileName,
          binding.nameRange
        )
      );
      return;
    }

    const member = findProperty(component, binding.name);
    if (!member) {
      issues.push(
        issue(
          'unknown-template-member',
          `Property '${binding.name}' is not present on '${binding.elementTagName}'.`,
          fileName,
          binding.nameRange
        )
      );
      return;
    }

    const target = await this.registry.memberWriteType(
      component.declarationEvidence.id,
      binding.name,
      options
    );
    const source = await this.expressionReference(
      fileName,
      binding.expressionRanges[0],
      references,
      options
    );
    if (!target || !source) {
      issues.push(
        issue(
          'binding-type-unavailable',
          `Checker types are unavailable for '${binding.name}'.`,
          fileName,
          binding.nameRange
        )
      );
      return;
    }

    if (
      !(await this.isOrdinaryBindingValue(
        fileName,
        binding,
        source,
        issues,
        options
      ))
    ) {
      return;
    }

    const assignable = await this.registry.isAssignable(
      source,
      target.reference,
      options
    );
    if (!assignable) {
      const [sourceTypeText, targetTypeText] = await Promise.all([
        this.registry.getTypeText(source, options),
        this.registry.getTypeText(target.reference, options),
      ]);
      diagnostics.push({
        source: 'no-incompatible-type-binding',
        message: `Type '${sourceTypeText}' is not assignable to '${targetTypeText}'.`,
        fileName,
        range: binding.nameRange,
        severity: 'error',
        sourceTypeText,
        targetTypeText,
      });
    }
  }

  private async checkBooleanBinding(
    fileName: string,
    view: RegistryView,
    binding: LitBindingRecord,
    diagnostics: AnalyzerDiagnostic[],
    issues: AnalysisIssue[],
    references: ExpressionReferenceCache,
    options?: DiscoveryOperationOptions
  ): Promise<void> {
    if (
      binding.shape !== 'expression-only' ||
      !binding.name ||
      !binding.nameRange ||
      !binding.expressionRanges[0]
    ) {
      return;
    }

    const component = view.byTagName(binding.elementTagName ?? '');
    const attribute = component
      ? resolveAttribute(component, binding.name)
      : undefined;
    const memberName = component
      ? (attribute?.attribute.fieldName ??
        (findProperty(component, binding.name) ? binding.name : undefined))
      : undefined;
    if (!component || !memberName) {
      issues.push(
        issue(
          'unknown-template-member',
          `Boolean attribute '${binding.name}' is not present on '${binding.elementTagName}'.`,
          fileName,
          binding.nameRange
        )
      );
      return;
    }

    const target = await this.registry.memberType(
      component.declarationEvidence.id,
      memberName,
      options
    );
    const source = await this.expressionReference(
      fileName,
      binding.expressionRanges[0],
      references,
      options
    );
    if (!target || !source) {
      issues.push(
        issue(
          'binding-type-unavailable',
          `Checker types are unavailable for '${binding.name}'.`,
          fileName,
          binding.nameRange
        )
      );
      return;
    }

    if (
      !(await this.isOrdinaryBindingValue(
        fileName,
        binding,
        source,
        issues,
        options
      ))
    ) {
      return;
    }

    const compatibility = await this.litSemantics.checkBooleanBinding(
      source,
      target.reference,
      options
    );
    if (compatibility === 'incomplete') {
      issues.push(
        issue(
          'binding-type-unavailable',
          `The boolean binding '${binding.name}' has incomplete checker semantics.`,
          fileName,
          binding.nameRange
        )
      );
      return;
    }
    if (compatibility !== 'compatible') {
      const [sourceTypeText, targetTypeText] = await Promise.all([
        this.registry.getTypeText(source, options),
        this.registry.getTypeText(target.reference, options),
      ]);
      diagnostics.push({
        source: 'no-incompatible-type-binding',
        message:
          compatibility === 'incompatible-source'
            ? `Type '${sourceTypeText}' is not assignable to 'boolean | null | undefined'.`
            : `Boolean binding '${binding.name}' targets non-boolean type '${targetTypeText}'.`,
        fileName,
        range: binding.nameRange,
        severity: 'error',
        sourceTypeText,
        targetTypeText,
      });
    }
  }

  private async checkEventBinding(
    fileName: string,
    binding: LitBindingRecord,
    diagnostics: AnalyzerDiagnostic[],
    issues: AnalysisIssue[],
    references: ExpressionReferenceCache,
    options?: DiscoveryOperationOptions
  ): Promise<void> {
    if (
      binding.shape !== 'expression-only' ||
      !binding.name ||
      !binding.nameRange ||
      !binding.expressionRanges[0]
    ) {
      return;
    }

    const source = await this.expressionReference(
      fileName,
      binding.expressionRanges[0],
      references,
      options
    );
    if (!source) {
      issues.push(
        issue(
          'binding-type-unavailable',
          `Checker type is unavailable for event '${binding.name}'.`,
          fileName,
          binding.nameRange
        )
      );
      return;
    }

    if (
      !(await this.isOrdinaryBindingValue(
        fileName,
        binding,
        source,
        issues,
        options
      ))
    ) {
      return;
    }

    const compatibility = await this.litSemantics.checkEventListener(
      source,
      options
    );
    if (compatibility === 'incomplete') {
      issues.push(
        issue(
          'binding-type-unavailable',
          `The event binding '${binding.name}' has incomplete checker semantics.`,
          fileName,
          binding.nameRange
        )
      );
      return;
    }
    if (compatibility === 'incompatible') {
      const sourceTypeText = await this.registry.getTypeText(source, options);
      diagnostics.push({
        source: 'no-noncallable-event-binding',
        message: `Event listener type '${sourceTypeText}' is not callable and has no callable handleEvent.`,
        fileName,
        range: binding.nameRange,
        severity: 'error',
        sourceTypeText,
      });
    }
  }

  private async isOrdinaryBindingValue(
    fileName: string,
    binding: LitBindingRecord,
    source: SemanticReference,
    issues: AnalysisIssue[],
    options?: DiscoveryOperationOptions
  ): Promise<boolean> {
    const classification = await this.litSemantics.classifyBindingValue(
      source,
      options
    );
    if (classification === 'ordinary') {
      return true;
    }

    issues.push(
      issue(
        classification === 'unsupported'
          ? 'unsupported-lit-binding-value'
          : 'binding-type-unavailable',
        classification === 'unsupported'
          ? `The Lit value bound to '${binding.name}' requires runtime directive or sentinel semantics.`
          : `The value bound to '${binding.name}' has incomplete checker semantics.`,
        fileName,
        binding.nameRange ?? binding.expressionRanges[0]
      )
    );
    return false;
  }

  private async expressionReference(
    fileName: string,
    range: SourceRange,
    references: ExpressionReferenceCache,
    options?: DiscoveryOperationOptions
  ): Promise<SemanticReference | undefined> {
    const key = `${range.start}:${range.end}`;
    const cached = references.get(key);
    if (cached) return cached;
    const reference = this.registry.getTypeAtRange(fileName, range, options);
    references.set(key, reference);
    return reference;
  }
}

function litTemplateKind(
  declaration: DeclarationEvidence | undefined
): 'html' | 'static-html' | undefined {
  const fileName = declaration?.fileName.replaceAll('\\', '/');
  if (
    declaration?.package?.name !== 'lit-html' ||
    declaration.exportName !== 'html' ||
    !fileName
  ) {
    return undefined;
  }
  return fileName.endsWith('/static.d.ts') || fileName.endsWith('/static.js')
    ? 'static-html'
    : 'html';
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
    if (document.hasStaticValueUncertainty) continue;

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
        candidate.nameRange &&
        candidate.nameRange.start <= position &&
        position < candidate.nameRange.end
    );
    if (binding) return binding;
  }
  return undefined;
}

function addUnsupportedBindingIssues(
  fileName: string,
  documents: readonly LitTemplateDocument[],
  issues: AnalysisIssue[]
): void {
  for (const document of documents) {
    for (const binding of document.bindings) {
      if (binding.expressionIndexes.length === 0) continue;
      const range = binding.nameRange ?? binding.expressionRanges[0];
      if (!range) continue;

      if (
        binding.shape === 'mixed' &&
        ['property', 'boolean-attribute', 'event-listener'].includes(
          binding.kind
        )
      ) {
        issues.push(
          issue(
            'unsupported-mixed-binding',
            `Mixed '${binding.kind}' values are outside expression-only analysis.`,
            fileName,
            range
          )
        );
      } else if (binding.kind === 'attribute') {
        issues.push(
          issue(
            'unsupported-attribute-binding',
            'Ordinary attribute analysis requires explicit converter semantics.',
            fileName,
            range
          )
        );
      } else if (binding.kind === 'child' || binding.kind === 'element') {
        issues.push(
          issue(
            'unsupported-binding-kind',
            `The '${binding.kind}' binding kind is outside this analysis slice.`,
            fileName,
            range
          )
        );
      }
    }
  }
}

function requiredComponentIds(
  view: RegistryView,
  documents: readonly LitTemplateDocument[]
): string[] {
  const ids = new Set<string>();
  for (const document of documents) {
    for (const binding of document.bindings) {
      const needsDiagnostics =
        binding.shape === 'expression-only' &&
        ['property', 'boolean-attribute'].includes(binding.kind);
      const needsPropertyFeatures =
        binding.kind === 'property' && binding.name && binding.nameRange;
      if (!needsDiagnostics && !needsPropertyFeatures) {
        continue;
      }

      const component = view.byTagName(binding.elementTagName ?? '');
      if (component) ids.add(component.declarationEvidence.id);
    }
  }
  return [...ids];
}

function issue(
  code: string,
  message: string,
  fileName: string,
  range: SourceRange
): AnalysisIssue {
  return {code, message, fileName, range};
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
    current.snapshotId !== captured.snapshotId ||
    current.generation !== captured.generation
  ) {
    throw new Error(
      'Template analysis was superseded by a newer registry view.'
    );
  }
}
