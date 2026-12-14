import {AnalysisCapability} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {findEvent, findSlot, optionalMetadataCoverage} from '../../registry.js';
import {candidate} from './builtins.js';
import type {Targets} from './targets.js';
import type {LitBindingRecord, LitTemplateDocument} from '../lit-document.js';

export async function checkNames(
  targets: Targets,
  document: LitTemplateDocument
) {
  const {context} = targets;
  const elements = new Map(
    document.elements.map((item) => [item.elementId, item])
  );

  const slots = new Map<string, LitBindingRecord>();

  for (const binding of document.bindings) {
    if (
      binding.name?.toLowerCase() === 'slot' &&
      binding.kind === 'attribute' &&
      binding.elementId
    )
      slots.set(binding.elementId, binding);
    if (
      binding.kind !== 'event-listener' ||
      binding.shape !== 'expression-only' ||
      !binding.nameRange ||
      !binding.name ||
      !context.enabled('no-unknown-event')
    )
      continue;
    const tag = binding.elementTagName ?? '';
    const component = targets.component(tag);
    if (component) {
      if (
        findEvent(component, binding.name) ||
        optionalMetadataCoverage(component, AnalysisCapability.events) !==
          'documented'
      )
        continue;
    } else if (!(await targets.instance(tag))) continue;
    const events = await targets.global('HTMLElementEventMap');
    if (events && !(await events.getProperty(binding.name)))
      candidate(context, 'no-unknown-event', {
        document,
        range: binding.nameRange,
        message: `Unknown event '${binding.name}'.`,
      });
  }

  for (const element of elements.values()) {
    const {tagName: tag, tagRange: range} = element;
    if (!range) continue;
    if (
      context.enabled('no-unknown-tag-name') &&
      !targets.conflict(tag) &&
      !targets.component(tag) &&
      (await targets.global('HTMLElementTagNameMap')) &&
      !(await targets.instance(tag))
    ) {
      candidate(context, 'no-unknown-tag-name', {
        document,
        range,
        message: `Unknown HTML element <${tag}>.`,
      });
    }

    if (!context.enabled('no-unknown-slot') || !element.parentId) continue;
    const parent = elements.get(element.parentId);
    const component = parent && targets.component(parent.tagName);
    if (
      !component ||
      optionalMetadataCoverage(component, AnalysisCapability.slots) !==
        'documented'
    )
      continue;
    const slot = slots.get(element.elementId);
    if (slot && slot.shape !== 'static') continue;
    const name = slot?.strings?.[0] ?? '';
    if (!findSlot(component, name))
      candidate(context, 'no-unknown-slot', {
        document,
        range: slot?.valueRange ?? range,
        message: name
          ? `Unknown slot '${name}'.`
          : 'No default slot is documented.',
      });
  }
}
