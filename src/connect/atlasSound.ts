/**
 * Where Atlas's music can be heard by others. Atlas offers extensions no sound, so Connect notes the last nodes of its music
 * desk as Atlas connects them: everything the Sound page plays, each kind at the GM's level for it, is mixed at the master
 * volume, which goes through one limiter to the speakers. What players get is the mix before the master volume, which is
 * then the GM's own: a GM who turns it down for their headphones does not turn it down for the table.
 *
 * Told apart by the limiter's own numbers (Atlas 0.24: 20 to 1 from -1 dB, a hard knee, at 48 kHz): the sound of map
 * objects, of the dice and of other plugins goes through none like it. The first in a sound context is the table's; a later
 * one is the GM trying a track out in the library, which is nobody else's to hear. An Atlas that is built otherwise
 * is simply not heard: players then get no music, and nothing else changes.
 */
import type { TableSound } from '../app/online/music/MusicSender';

type Connect = AudioNode['connect'];
type Join = (from: AudioNode, to: AudioNode) => void;

const RATE = 48_000;
/** Atlas's desk is some ten connections; a context that makes more before any limiter is somebody else's. */
const MOST_BEFORE = 64;

function isMusicLimiter(node: AudioNode): boolean {
  return node instanceof DynamicsCompressorNode && node.ratio.value === 20 && node.knee.value === 0 && node.threshold.value === -1;
}

export class AtlasSound implements TableSound {
  private readonly listeners = new Set<() => void>();
  /** What was connected in a context before its limiter was; null once that is found, or too much was. */
  private readonly before = new WeakMap<BaseAudioContext, Array<[from: AudioNode, to: AudioNode]> | null>();
  /** Atlas's master volume, and Connect's node beside it that gets the same sound. */
  private beside: { master: AudioNode; mix: AudioNode } | null = null;
  private current: AudioNode | null = null;
  private restore: (() => void) | null = null;
  private join: Join = () => undefined;

  output(): AudioNode | null { return this.current; }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Watches from here on. Sound that already plays is heard once Atlas starts it anew. */
  start(): void {
    if (this.restore || typeof AudioNode === 'undefined' || typeof DynamicsCompressorNode === 'undefined') return;
    const { prototype } = AudioNode;
    const original = Reflect.get(prototype, 'connect') as (this: AudioNode, ...args: unknown[]) => unknown;
    this.join = (from, to) => { original.call(from, to); };
    const heard = (node: AudioNode, to: unknown): void => this.connected(node, to);
    let on = true;
    const watched = function (this: AudioNode, ...args: unknown[]): unknown {
      const result = original.apply(this, args);
      if (on) heard(this, args[0]);
      return result;
    };
    prototype.connect = watched as unknown as Connect;
    this.restore = () => {
      on = false;
      // Someone who came after us keeps their own; ours then only passes calls on.
      if (Reflect.get(prototype, 'connect') === watched) prototype.connect = original as unknown as Connect;
    };
  }

  stop(): void {
    this.restore?.();
    this.restore = null;
    this.beside = null;
    this.set(null);
    this.listeners.clear();
  }

  private connected(node: AudioNode, to: unknown): void {
    try {
      if (!(to instanceof AudioNode) || node.context.sampleRate !== RATE) return;
      // An echo Atlas adds later goes to the master volume too.
      if (to === this.beside?.master) this.join(node, this.beside.mix);
      const { context } = node;
      const before = this.before.get(context);
      if (before === null) return;
      if (to instanceof AudioDestinationNode && isMusicLimiter(node)) {
        this.before.set(context, null);
        this.found(context as AudioContext, node, before ?? []);
      } else if (!before) this.before.set(context, [[node, to]]);
      else if (before.length < MOST_BEFORE) before.push([node, to]);
      else this.before.set(context, null);
    } catch (error) {
      console.warn('[Atlas VTT Connect] Could not look at a sound:', error);
    }
  }

  private found(context: AudioContext, limiter: AudioNode, before: ReadonlyArray<[from: AudioNode, to: AudioNode]>): void {
    const into = (node: AudioNode): AudioNode[] => before.filter(([, to]) => to === node).map(([from]) => from);
    const [master, ...more] = into(limiter);
    const parts = master && more.length === 0 ? into(master) : [];
    let output = limiter;
    this.beside = null;
    if (master && parts.length > 0) {
      const mix = context.createGain();
      // The same limiter once more: several sounds at once may be louder than a wire carries.
      const own = new DynamicsCompressorNode(context, { threshold: -1, knee: 0, ratio: 20, attack: 0.003, release: 0.25 });
      for (const part of parts) this.join(part, mix);
      this.join(mix, own);
      this.beside = { master, mix };
      output = own;
    }
    context.addEventListener('statechange', () => {
      if (context.state !== 'closed' || this.current !== output) return;
      this.beside = null;
      this.set(null);
    });
    this.set(output);
  }

  private set(node: AudioNode | null): void {
    if (node === this.current) return;
    this.current = node;
    for (const listener of [...this.listeners]) listener();
  }
}
