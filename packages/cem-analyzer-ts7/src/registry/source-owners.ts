/**
 * Reverse index for evidence keyed by declaration ID. Successive registry
 * views share the table while only coordinates move. Editing membership
 * copies the table once, then only the buckets touched by that edit.
 */
export class SourceOwners {
  private buckets = new Map<string, Set<string>>();
  private writable = new Set<string>();
  private shared = false;

  fork(): SourceOwners {
    const next = new SourceOwners();
    next.buckets = this.buckets;
    this.shared = next.shared = true;
    return next;
  }

  owners(file: string) {
    return this.buckets.get(file)?.values() ?? [];
  }

  affected(files: Iterable<string>) {
    const ids = new Set<string>();
    for (const file of files) for (const id of this.owners(file)) ids.add(id);
    return ids;
  }

  add(id: string, files: Iterable<string>) {
    for (const file of files) this.write(file).add(id);
  }

  remove(id: string, files: Iterable<string>) {
    for (const file of files) {
      if (!this.buckets.get(file)?.has(id)) continue;
      const owners = this.write(file);
      owners.delete(id);
      if (!owners.size) this.buckets.delete(file);
    }
  }

  private write(file: string) {
    if (this.shared) {
      this.buckets = new Map(this.buckets);
      this.writable.clear();
      this.shared = false;
    }
    let owners = this.buckets.get(file);
    if (!owners || !this.writable.has(file)) {
      owners = new Set(owners);
      this.buckets.set(file, owners);
      this.writable.add(file);
    }
    return owners;
  }
}
