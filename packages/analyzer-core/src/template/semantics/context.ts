import type {
  SourceRange,
  DiscoveryOperationOptions,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import type {RegistryView} from '../../registry.js';
import type {RegistrySession} from '../../session.js';
import type {BindingContext} from '../binding-context.js';
import type {Targets} from './targets.js';

export interface SemanticInput {
  readonly view: RegistryView;
  readonly registry: Pick<RegistrySession, 'memberType' | 'memberWriteType'>;
  readonly checks: BindingContext;
  readonly options: DiscoveryOperationOptions | undefined;
}

export interface SemanticContext extends SemanticInput {
  readonly targets: Targets;
  incomplete(code: string, message: string, range: SourceRange): void;
}
