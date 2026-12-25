import {randomUUID} from 'node:crypto';
import {lstatSync, realpathSync, statSync} from 'node:fs';
import {open, rename, unlink} from 'node:fs/promises';
import {basename, dirname, join, resolve} from 'node:path';
import type {Writable} from 'node:stream';

export async function publishStdout(
  stdout: Writable,
  report: string
): Promise<void> {
  try {
    await new Promise<void>((resolve, reject) => {
      // A failed write can also emit an error after its callback runs.
      stdout.once('error', reject);
      stdout.write(report, (error) => {
        if (error) {
          reject(error);
          return;
        }

        stdout.off('error', reject);
        resolve();
      });
    });
  } catch (error) {
    throw new Error('Cannot write report to stdout: ' + String(error), {
      cause: error,
    });
  }
}

function identity(file: string) {
  const {dev, ino} = statSync(file, {bigint: true});
  return ino ? String(dev) + ':' + String(ino) : undefined;
}

export class ReportDestination {
  private readonly path: string;
  private readonly paths = new Set<string>();
  private readonly identities = new Set<string>();

  constructor(file: string) {
    this.path = resolve(file);
  }

  protect(input: string) {
    this.paths.add(resolve(input));
    this.paths.add(realpathSync(input));
    const key = identity(input);
    if (key) this.identities.add(key);
  }

  private verify() {
    const path = this.path;
    const entry = lstatSync(path, {throwIfNoEntry: false});
    const canonical = entry
      ? realpathSync(path)
      : join(realpathSync(dirname(path)), basename(path));
    const key = entry && identity(path);
    if (
      this.paths.has(path) ||
      this.paths.has(canonical) ||
      (key && this.identities.has(key))
    ) {
      throw new Error('--out-file conflicts with an input file: ' + path);
    }
    if (entry && !entry.isFile())
      throw new Error('--out-file must be a regular file: ' + path);
  }

  async publish(report: string) {
    this.verify();
    const temporary = join(dirname(this.path), '.lit-' + randomUUID() + '.tmp');
    const handle = await open(temporary, 'wx');
    try {
      try {
        await handle.writeFile(report, 'utf8');
      } finally {
        await handle.close();
      }
      this.verify();
      await rename(temporary, this.path);
    } catch (error) {
      await unlink(temporary);
      throw error;
    }
  }
}
