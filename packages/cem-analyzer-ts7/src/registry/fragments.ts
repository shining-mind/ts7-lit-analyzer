import type {ComponentFrameworkFragment as Fragment} from '../strategies/index.js';
import type {Relocation} from './relocation.js';
import {countWork} from '../work.js';

/** Neutral fragments grouped by their canonical declaration file. File edits
 * replace only the buckets whose facts or coordinates depend on the input. */
export class FragmentIndex {
  private readonly files: Map<string, Map<string, Fragment>>;

  constructor(
    fragments: readonly Fragment[],
    previous?: FragmentIndex,
    replace?: ReadonlySet<string>
  ) {
    this.files = new Map(previous?.files);
    if (replace) for (const file of replace) this.files.delete(file);
    for (const fragment of fragments) {
      const {fileName, id} = fragment.declaration;
      const bucket = this.files.get(fileName) ?? new Map<string, Fragment>();
      bucket.set(id, fragment);
      this.files.set(fileName, bucket);
    }
  }

  get(id: string) {
    return this.files.get(id.slice(0, id.lastIndexOf('#')))?.get(id);
  }

  forFile(file: string) {
    return this.files.get(file)?.values() ?? [];
  }

  relocate(files: ReadonlySet<string>, relocation: Relocation) {
    const moved: Fragment[] = [];
    for (const file of files) {
      for (const value of this.forFile(file))
        moved.push(relocation.fragment(value));
    }
    countWork('relocated', moved.length);
    return moved.length ? new FragmentIndex(moved, this, files) : this;
  }
}
