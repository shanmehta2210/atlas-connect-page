/**
 * File bytes shared by the transfers sending a fingerprint at this moment: read
 * once, when the first transfer gets to it, and let go when no transfer sends it
 * any more and its read has ended (a player who asks later reads, and the registry
 * verifies, again).
 */
import type { AssetFile } from '../scene/sceneContracts';

interface Shared {
  holders: number;
  file: Promise<AssetFile | null> | null;
  /** The read is still running: let go of only once it ends, so asking and cancelling over and over never starts a second one. */
  reading: boolean;
}

export class SharedReads {
  private readonly entries = new Map<string, Shared>();

  constructor(private readonly read: (id: string) => Promise<AssetFile | null>) {}

  hold(id: string): void {
    const entry = this.entries.get(id);
    if (entry) entry.holders++;
    else this.entries.set(id, { holders: 1, file: null, reading: false });
  }

  release(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.holders = Math.max(0, entry.holders - 1);
    if (entry.holders === 0 && !entry.reading) this.entries.delete(id);
  }

  /** The file behind a held fingerprint, read on first use; null when it is not held or cannot be served. */
  file(id: string): Promise<AssetFile | null> {
    const entry = this.entries.get(id);
    if (!entry) return Promise.resolve(null);
    if (!entry.file) {
      entry.reading = true;
      entry.file = this.read(id).catch(() => null).then((file) => {
        entry.reading = false;
        if (entry.holders === 0 && this.entries.get(id) === entry) this.entries.delete(id);
        return file;
      });
    }
    return entry.file;
  }

  clear(): void {
    this.entries.clear();
  }
}
