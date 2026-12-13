import type {DiscoveryOperationOptions} from '../contracts.js';
import {assertNotCancelled} from './operations.js';

/** Runs operations in call order without chaining their rejection states. */
export class OperationQueue {
  private tail: Promise<void> = Promise.resolve();
  private operationCount = 0;

  get pending(): boolean {
    return this.operationCount > 0;
  }

  idle(): Promise<void> {
    return this.tail;
  }

  async run<T>(
    operation: () => Promise<T>,
    options?: DiscoveryOperationOptions
  ): Promise<T> {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.operationCount += 1;

    try {
      await previous;
      assertNotCancelled(options);
      return await operation();
    } finally {
      this.operationCount -= 1;
      release();
    }
  }
}
