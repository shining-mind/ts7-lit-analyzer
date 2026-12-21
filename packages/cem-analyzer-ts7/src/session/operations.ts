import type {DiscoveryOperationOptions} from '../contracts.js';

/**
 * Asserts that the operation has not been cancelled.
 *
 * @throws {unknown} The signal's abort reason, if the operation was cancelled.
 */
export function assertNotCancelled(options?: DiscoveryOperationOptions): void {
  options?.signal?.throwIfAborted();
}

const expectedGeneration = Symbol('expectedGeneration');

interface EnrichmentRequest extends DiscoveryOperationOptions {
  [expectedGeneration]?: number;
}

/** Carry a template reader's generation through the embedded registry adapter. */
export function forEnrichment(
  generation: number,
  options?: DiscoveryOperationOptions
): DiscoveryOperationOptions {
  const request: EnrichmentRequest = {
    ...options,
    [expectedGeneration]: generation,
  };
  return request;
}

export function assertEnrichmentCurrent(
  generation: number,
  options?: EnrichmentRequest
): void {
  const expected = options?.[expectedGeneration];
  if (expected !== undefined && generation !== expected) {
    throw new Error('Enrichment was superseded by a newer registry view.');
  }
}

// Template DTOs never expose member handles. Such reads need only the
// current checker and must not grow the history of public references.
const local = Symbol('currentSnapshotOnly');
interface MemberRead extends DiscoveryOperationOptions {
  [local]?: boolean;
}

export function currentSnapshotOnly(
  options?: DiscoveryOperationOptions
): DiscoveryOperationOptions {
  const request: MemberRead = {...options, [local]: true};
  return request;
}

export function needsSuccessor(options?: MemberRead): boolean {
  return !options?.[local];
}
