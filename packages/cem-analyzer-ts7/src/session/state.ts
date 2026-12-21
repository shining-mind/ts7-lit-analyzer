import type {DiscoveryResult, TaggedTemplateRecord} from '../contracts.js';
import type {ConsumerExports} from '../discovery/discovery.js';
import type {FragmentIndex} from '../registry/fragments.js';
import type {RegistrationIndex} from '../registry/registration-index.js';
import type {Contributions} from './contributions.js';
import type {DiscoverySnapshot} from './snapshot-factory.js';

/** Lazy evidence belongs to a single committed or proposed snapshot. */
export interface SessionState extends DiscoverySnapshot {
  index?: RegistrationIndex | undefined;
  fullFragments?: FragmentIndex | undefined;
  contributions?: Contributions | undefined;
  consumerExports?: ConsumerExports | undefined;
  observation?: AbortSignal | undefined;
  /** A shared recovery can predate the most recent unrelated script edit. */
  metadataOverlays?: ReadonlyMap<string, string>;
  templates?: Map<string, Promise<TaggedTemplateRecord[]>>;
  result?: DiscoveryResult;
}
