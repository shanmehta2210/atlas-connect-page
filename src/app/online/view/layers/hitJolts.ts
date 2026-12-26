/**
 * A token that is hit jolts sideways and flushes for a moment (`PlayerToken.hits` grew), so players see that a blow told
 * without a number. Its art and ring move; its bars and name stay to be read. Nothing plays for a token first seen, in
 * another scene, or for a viewer who asked for less motion.
 */
export const JOLT_MS = 420;
/** The widest swing, as a share of the token's size, and how strongly it flushes at first. */
const SWING = 0.085;
const FLUSH = 0.5;
const SWINGS = 3;

export interface Jolt {
  /** How far to the side, as a share of the token's size. */
  shift: number;
  /** How strong the flush is, 0 to 1. */
  flush: number;
}

const STILL: Jolt = { shift: 0, flush: 0 };

/** The jolt `progress` (0 to 1) into its way: widest at once, dying out. */
export function joltAt(progress: number): Jolt {
  if (progress < 0 || progress >= 1) return STILL;
  const fading = (1 - progress) ** 2;
  return { shift: -Math.sin(progress * SWINGS * 2 * Math.PI) * fading * SWING, flush: fading * FLUSH };
}

interface Kept { hits: number; start: number | null }

export class HitJolts {
  private readonly tokens = new Map<string, Kept>();
  private readonly seen = new Set<string>();
  private sceneId: string | null = null;

  constructor(private readonly now: () => number, private readonly reducedMotion: () => boolean = () => false) {}

  begin(sceneId: string): void {
    if (sceneId !== this.sceneId) {
      this.sceneId = sceneId;
      this.tokens.clear();
    }
    this.seen.clear();
  }

  /** The jolt of `tokenId` in this frame, which was hit `hits` times so far. */
  frame(tokenId: string, hits: number): Jolt {
    this.seen.add(tokenId);
    const kept = this.tokens.get(tokenId);
    if (!kept) {
      this.tokens.set(tokenId, { hits, start: null });
      return STILL;
    }
    if (hits > kept.hits && !this.reducedMotion()) kept.start = this.now();
    kept.hits = hits;
    if (kept.start === null) return STILL;
    const progress = (this.now() - kept.start) / JOLT_MS;
    if (progress >= 1) kept.start = null;
    return joltAt(progress);
  }

  /** Tokens out of sight are forgotten: one that comes back does not jolt for what happened meanwhile. */
  end(): void {
    for (const id of [...this.tokens.keys()]) if (!this.seen.has(id)) this.tokens.delete(id);
  }

  animating(): boolean {
    for (const kept of this.tokens.values()) if (kept.start !== null) return true;
    return false;
  }
}
