import {
  isResolvedSetterType,
  readProgramSource,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {SymbolFlags, type Type} from 'typescript/async';
import {
  isClassDeclaration,
  isClassExpression,
  isSetAccessorDeclaration,
  SyntaxKind,
} from 'typescript/ast';
import type {
  MemberConfiguration,
  WebComponentRecord,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import type {Event as ComponentEvent} from 'custom-elements-manifest';
import {AnalysisCapability} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {
  findEvent,
  findProperty,
  optionalMetadataCoverage,
  resolveAttribute,
  capabilityStatus,
  type AttributeResolution,
} from '../../registry.js';
import type {SemanticInput} from './context.js';
import {builtInHtmlVocabulary, nativeAttributeEvidence} from './html-data.js';
import {conversion, type Conversion} from './conversion.js';
import {evidence} from './evidence.js';
import {genericField, genericReceiver} from './generic-writes.js';
import {hasSvgAttribute} from './svg-data.js';
import {nodeAt} from './nodes.js';

const globalNames = new Set(
  'accesskey autocapitalize autofocus class contenteditable dir draggable enterkeyhint exportparts hidden id inert inputmode is itemid itemprop itemref itemscope itemtype lang nonce part popover role slot spellcheck style tabindex title translate'.split(
    ' '
  )
);

const aria = new Set(
  'activedescendant atomic autocomplete braillelabel brailleroledescription busy checked colcount colindex colindextext colspan controls current describedby description details disabled dropeffect errormessage expanded flowto grabbed haspopup hidden invalid keyshortcuts label labelledby level live modal multiline multiselectable orientation owns placeholder posinset pressed readonly relevant required roledescription rowcount rowindex rowindextext rowspan selected setsize sort valuemax valuemin valuenow valuetext'.split(
    ' '
  )
);

const native = new Set(
  'accept action alt autocomplete autoplay capture checked cols colspan controls default disabled download for form height href label list loop max maxlength min minlength multiple muted name open pattern placeholder readonly rel required reversed rows rowspan selected size span src start step target type value width wrap'.split(
    ' '
  )
);

type PropertyTarget =
  | Type
  | 'unknown-template-component'
  | 'unknown-template-member'
  | 'binding-type-unavailable';

export interface AttributeTarget {
  kind: 'known' | 'missing' | 'unavailable';
  name?: string;
  description?: string;
  boolean?: boolean;
  choices?: ReadonlySet<string>;
  conversion?: Conversion;
  type?: Type;
  acceptsBooleanText?: boolean;
  keywords?: ReadonlySet<string>;
  asciiCaseInsensitive?: boolean;
  config?: MemberConfiguration;
  resolution?: AttributeResolution;
  fieldName?: string;
}

export interface EventTarget {
  kind: 'known' | 'missing' | 'unavailable';
  component?: WebComponentRecord;
  event?: ComponentEvent;
  type?: Type;
  documentation?: string;
}

export class Targets {
  readonly context: SemanticInput;
  private readonly globals = new Map<string, Promise<Type | undefined>>();
  private readonly instances = new Map<string, Promise<Type | undefined>>();
  private receivers?: Map<string, Promise<Type | undefined>>;
  private readonly writes = new Map<string, Promise<PropertyTarget>>();
  private readonly attributes = new Map<string, Promise<AttributeTarget>>();
  private readonly events = new Map<string, Promise<EventTarget>>();
  private readonly iterations = new Map<number, Promise<Type[] | undefined>>();

  readonly svg: boolean;
  private svgTargets?: Targets;

  constructor(context: SemanticInput, svg = false) {
    this.context = context;
    this.svg = svg;
  }

  forNamespace(namespace?: 'svg'): Targets {
    if (namespace === 'svg' && !this.svg) {
      return (this.svgTargets ??= new Targets(this.context, true));
    }

    return this;
  }

  elementMap() {
    return this.global(
      this.svg ? 'SVGElementTagNameMap' : 'HTMLElementTagNameMap'
    );
  }

  eventMap() {
    return this.global(this.svg ? 'SVGElementEventMap' : 'HTMLElementEventMap');
  }

  conflict(tag: string) {
    return !this.svg && evidence(this.context.view).conflicts.has(tag);
  }

  component(tag: string) {
    return this.svg || this.conflict(tag)
      ? undefined
      : this.context.view.byTagName(tag);
  }

  event(tag: string, name: string, includePresentation = false) {
    const key = JSON.stringify([tag, name, includePresentation]);
    let pending = this.events.get(key);
    if (!pending) {
      pending = this.lookupEvent(tag, name, includePresentation);
      this.events.set(key, pending);
    }

    return pending;
  }

  private async lookupEvent(
    tag: string,
    name: string,
    includePresentation: boolean
  ): Promise<EventTarget> {
    const custom = !this.svg && this.context.htmlData?.hasEvent(tag, name);
    const component = this.component(tag);
    if (component) {
      const event = findEvent(component, name);
      const dispatched = component.eventDispatches?.some(
        (dispatch) => dispatch.name === name
      );
      if (event || dispatched) {
        return {
          kind: 'known',
          component,
          ...(event && {event}),
          ...(event?.description && {documentation: event.description}),
        };
      }
    }

    if (custom && !includePresentation) return {kind: 'known'};
    if (!component) {
      const instance = await this.instance(tag);
      if ((!instance || instance.isErrorType()) && !custom) {
        return {kind: 'unavailable'};
      }
    }

    const events = await this.eventMap();
    const member = events && (await events.getProperty(name));
    if (member) {
      if (!includePresentation) return {kind: 'known'};

      const type = await this.context.checks.checker.getTypeOfPropertyOfType(
        events,
        name
      );
      const documentation = this.svg
        ? undefined
        : (await builtInHtmlVocabulary()).event(tag, name)?.description;
      return {
        kind: 'known',
        ...(type && !type.isErrorType() && {type}),
        ...(documentation && {documentation}),
      };
    }

    if (custom) return {kind: 'known'};
    if (
      (component &&
        optionalMetadataCoverage(component, AnalysisCapability.events) !==
          'documented') ||
      !events
    ) {
      return {kind: 'unavailable'};
    }

    return {kind: 'missing'};
  }

  global(name: string) {
    let pending = this.globals.get(name);
    if (!pending) {
      const {checker} = this.context.checks;
      pending = checker
        .resolveName(name, SymbolFlags.Type)
        .then((symbol) =>
          symbol ? checker.getDeclaredTypeOfSymbol(symbol) : undefined
        );

      this.globals.set(name, pending);
    }

    return pending;
  }

  iterationValues(type: Type) {
    let pending = this.iterations.get(type.id);
    if (!pending) {
      pending = this.lookupIterationValues(type);
      this.iterations.set(type.id, pending);
    }

    return pending;
  }

  private async lookupIterationValues(type: Type) {
    const iterable = await this.global('Iterable');
    if (!iterable) return;
    // String property lookup escapes symbol keys. Compare the unique key from
    // this program's Iterable declaration with the instantiated member instead.
    const key = (await iterable.getProperties()).find((member) =>
      member.escapedName.startsWith('__@iterator@')
    )?.escapedName;

    if (!key) return;
    const method = (await type.getProperties()).find(
      (member) => member.escapedName === key
    );

    if (!method || method.flags & SymbolFlags.Optional) return;

    const {checker} = this.context.checks;
    const iterator = await callResult(await checker.getTypeOfSymbol(method));
    if (!iterator) return;
    const next = await checker.getTypeOfPropertyOfType(iterator, 'next');
    const result = next && (await callResult(next));
    if (!result) return;

    const values: Type[] = [];
    for (const part of result.isUnionType()
      ? await result.getTypes()
      : [result]) {
      // The completion value of a generator never reaches the child part.
      const done = await checker.getTypeOfPropertyOfType(part, 'done');
      if (done?.isBooleanLiteralType() && done.value) continue;
      const value = await checker.getTypeOfPropertyOfType(part, 'value');
      if (!value) return;
      values.push(value);
    }

    return values;
  }

  instance(tag: string) {
    let pending = this.instances.get(tag);
    if (!pending) {
      pending = this.lookup(tag);
      this.instances.set(tag, pending);
    }

    return pending;
  }

  private async lookup(tag: string) {
    if (this.conflict(tag)) return;
    const {checker, program} = this.context.checks;
    const component = this.component(tag);
    if (component) {
      const evidence = component.declarationEvidence;
      const source = await readProgramSource(program, evidence.fileName);
      const node = source && nodeAt(source, evidence.range);
      if (!node || !(isClassDeclaration(node) || isClassExpression(node)))
        return;
      return checker.getDeclaredTypeOfSymbol(
        await checker.getSymbolOfDeclaration(node)
      );
    }

    const map = await this.elementMap();
    return map ? checker.getTypeOfPropertyOfType(map, tag) : undefined;
  }

  private receiver(tag: string) {
    const receivers = (this.receivers ??= new Map());
    let receiver = receivers.get(tag);
    if (!receiver) {
      receiver = genericReceiver(this, tag);
      receivers.set(tag, receiver);
    }

    return receiver;
  }

  property(tag: string, name: string) {
    const key = JSON.stringify([tag, name]);
    let pending = this.writes.get(key);
    if (!pending) {
      pending = this.lookupWrite(tag, name);
      this.writes.set(key, pending);
    }

    return pending;
  }

  private async lookupWrite(
    tag: string,
    name: string,
    role: 'attribute' | 'property' = 'property'
  ): Promise<PropertyTarget> {
    const target = await this.writeType(tag, name, role);
    if (target && !target.isErrorType()) return target;
    const instance = await this.instance(tag);
    if (!instance) return 'unknown-template-component';
    if (!instance.isErrorType() && !(await instance.getProperty(name)))
      return 'unknown-template-member';
    return 'binding-type-unavailable';
  }

  private async writeType(
    tag: string,
    name: string,
    role: 'attribute' | 'property'
  ) {
    const component = this.component(tag);
    const {registry, options, checks} = this.context;
    if (component && findProperty(component, name)) {
      const target = await registry.memberWriteType(
        component.declarationEvidence.id,
        name,
        options
      );

      if (!target) {
        return;
      }

      const write = await checks.member(target.reference);
      if (
        component.hasTypeParameters &&
        role === 'property' &&
        !write.isErrorType()
      ) {
        return genericField(
          checks.checker,
          await this.receiver(tag),
          name,
          write
        );
      }

      return write;
    }

    const instance = await this.instance(tag);
    if (!instance || instance.isErrorType()) return;
    const {checker} = checks;
    const member = await checker.getPropertyOfType(instance, name);
    if (!member || (await checker.isReadonlySymbol(member))) return;

    const generic = component
      ? component.hasTypeParameters
      : instance.isTypeReference() && !instance.isClassOrInterface();
    if (!component && !generic && !(member.flags & SymbolFlags.SetAccessor)) {
      return checker.getTypeOfPropertyOfType(instance, name);
    }

    for (const handle of member.declarations) {
      const declaration = await handle.resolve();
      if (!declaration) return;
      if (
        'modifiers' in declaration &&
        Array.isArray(declaration.modifiers) &&
        declaration.modifiers.some(
          (mod) =>
            mod.kind === SyntaxKind.PrivateKeyword ||
            mod.kind === SyntaxKind.ProtectedKeyword
        )
      )
        return;
      if (isSetAccessorDeclaration(declaration)) {
        if (
          generic &&
          (!component || role === 'property') &&
          !(await this.receiver(tag))
        ) {
          return;
        }

        const parameter = declaration.parameters[0];
        if (!parameter) {
          return;
        }

        const type = await checker.getTypeAtLocation(parameter);
        return (await isResolvedSetterType(checker, type)) ? type : undefined;
      }
    }

    if (generic && role === 'property') {
      return genericField(checker, await this.receiver(tag), name);
    }

    return checker.getTypeOfPropertyOfType(instance, name);
  }

  attributeResolution(tag: string, name: string) {
    const component = this.component(tag);
    return (
      component &&
      (resolveAttribute(component, name) ??
        resolveAttribute(component, name.toLowerCase()))
    );
  }

  attribute(tag: string, name: string) {
    const key = JSON.stringify([tag, name]);
    let pending = this.attributes.get(key);
    if (!pending) {
      pending = this.lookupAttribute(tag, name);
      this.attributes.set(key, pending);
    }

    return pending;
  }

  private async lookupAttribute(
    tag: string,
    name: string
  ): Promise<AttributeTarget> {
    if (this.svg) {
      const instance = await this.instance(tag);
      if (!instance || instance.isErrorType()) {
        return {kind: 'unavailable'};
      }

      if (
        hasSvgAttribute(tag, name) ||
        /^data-.+/.test(name) ||
        (name.startsWith('aria-') && aria.has(name.slice(5)))
      ) {
        return {
          kind: 'known',
          conversion: 'String',
          acceptsBooleanText: name.startsWith('aria-'),
        };
      }

      return {kind: 'missing'};
    }

    if (this.conflict(tag)) return {kind: 'unavailable'};
    const component = this.component(tag);
    if (component) {
      const resolved = this.attributeResolution(tag, name);
      const field = resolved?.attribute.fieldName;
      if (resolved) {
        const target: AttributeTarget = {
          kind: 'known',
          name: resolved.attribute.name,
          resolution: resolved,
          ...(field && {fieldName: field}),
        };
        const config = component.memberConfigurations?.find(
          (item) => item.memberName === field
        );

        if (!field || !config) return target;
        const mode = await conversion(this.context.checks, config);
        if (!mode) return {...target, config};
        const type = component.hasTypeParameters
          ? await this.lookupWrite(tag, field, 'attribute')
          : await this.property(tag, field);
        return {
          ...target,
          config,
          conversion: mode,
          ...(typeof type === 'string' ? {} : {type}),
        };
      }
    }

    name = name.toLowerCase();
    const custom = this.context.htmlData?.attribute(tag, name);
    const nativeSemantics = nativeAttributeEvidence(tag, name);
    const nativeEvidence = (await builtInHtmlVocabulary()).attribute(tag, name);
    const nativeTarget = (): AttributeTarget => {
      const target: AttributeTarget = {
        ...nativeSemantics,
        ...nativeEvidence,
      };
      if (custom && !target.keywords && target.conversion === 'String')
        return {...target, ...custom};
      return target;
    };
    if (
      globalNames.has(name) ||
      /^data-.+/.test(name) ||
      (name.startsWith('aria-') && aria.has(name.slice(5)))
    )
      return nativeTarget();
    if (component) {
      if (
        custom &&
        !component.memberConfigurations?.some(
          (item) =>
            item.memberName.toLowerCase() === name &&
            (item.attribute.kind === 'disabled' ||
              item.attribute.kind === 'explicit' ||
              item.attribute.kind === 'unresolved')
        )
      ) {
        return custom;
      }

      if (
        capabilityStatus(component, AnalysisCapability.attributes) !==
          'complete' ||
        component.memberConfigurations?.some(
          (item) => item.attribute.kind === 'unresolved'
        )
      )
        return {kind: 'unavailable'};
      return {kind: 'missing'};
    }

    const instance = await this.instance(tag);
    if (!instance || instance.isErrorType())
      return custom ?? {kind: 'unavailable'};
    const property = nativeSemantics.propertyName ?? name;
    if (
      (native.has(name) || nativeSemantics.propertyName !== undefined) &&
      (await instance.getProperty(property))
    )
      return nativeTarget();
    return custom ?? {kind: 'missing'};
  }
}
async function callResult(method: Type) {
  const calls = await method.getCallSignatures();
  if (calls.length !== 1) return;
  return calls[0].getReturnType();
}
