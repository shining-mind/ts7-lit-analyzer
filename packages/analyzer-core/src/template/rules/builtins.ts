import type {RuleDefinition} from '../rule-engine/context.js';
import {rule as noBooleanInAttributeBinding} from './no-boolean-in-attribute-binding/rule.js';
import {rule as noComplexAttributeBinding} from './no-complex-attribute-binding/rule.js';
import {rule as noExpressionlessPropertyBinding} from './no-expressionless-property-binding/rule.js';
import {rule as noIncompatiblePropertyType} from './no-incompatible-property-type/rule.js';
import {rule as noIncompatibleTypeBinding} from './no-incompatible-type-binding/rule.js';
import {rule as noInvalidAttributeName} from './no-invalid-attribute-name/rule.js';
import {rule as noInvalidBooleanBinding} from './no-invalid-boolean-binding/rule.js';
import {rule as noInvalidCss} from './no-invalid-css/rule.js';
import {rule as noInvalidDirectiveBinding} from './no-invalid-directive-binding/rule.js';
import {rule as noInvalidTagName} from './no-invalid-tag-name/rule.js';
import {rule as noLegacyAttribute} from './no-legacy-attribute/rule.js';
import {rule as noMissingElementTypeDefinition} from './no-missing-element-type-definition/rule.js';
import {rule as noMissingGenericElementTypeDefinition} from './no-missing-generic-element-type-definition/rule.js';
import {rule as noMissingImport} from './no-missing-import/rule.js';
import {rule as noNoncallableEventBinding} from './no-noncallable-event-binding/rule.js';
import {rule as noNullableAttributeBinding} from './no-nullable-attribute-binding/rule.js';
import {rule as noPropertyVisibilityMismatch} from './no-property-visibility-mismatch/rule.js';
import {rule as noUnclosedTag} from './no-unclosed-tag/rule.js';
import {rule as noUnintendedMixedBinding} from './no-unintended-mixed-binding/rule.js';
import {rule as noUnknownAttribute} from './no-unknown-attribute/rule.js';
import {rule as noUnknownEvent} from './no-unknown-event/rule.js';
import {rule as noUnknownProperty} from './no-unknown-property/rule.js';
import {rule as noUnknownSlot} from './no-unknown-slot/rule.js';
import {rule as noUnknownTagName} from './no-unknown-tag-name/rule.js';

// The first matching check in each group owns the diagnostic, even when muted.
export const builtins = [
  noUnintendedMixedBinding,
  noExpressionlessPropertyBinding,
  noLegacyAttribute,

  noNullableAttributeBinding,
  noBooleanInAttributeBinding,
  noComplexAttributeBinding,
  noIncompatibleTypeBinding,

  noIncompatiblePropertyType,
  noInvalidAttributeName,
  noInvalidCss,
  noInvalidBooleanBinding,
  noInvalidDirectiveBinding,
  noInvalidTagName,
  noMissingElementTypeDefinition,
  noMissingGenericElementTypeDefinition,
  noMissingImport,
  noNoncallableEventBinding,
  noPropertyVisibilityMismatch,
  noUnclosedTag,
  noUnknownAttribute,
  noUnknownEvent,
  noUnknownProperty,
  noUnknownSlot,
  noUnknownTagName,
] as const satisfies readonly RuleDefinition[];

export type BuiltinRuleId = (typeof builtins)[number]['id'];
