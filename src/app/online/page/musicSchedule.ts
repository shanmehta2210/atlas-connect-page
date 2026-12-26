/**
 * When each piece of the GM's music starts on this page. Pieces come in small heaps over a line that is never quite even,
 * so some are gathered before the first plays; when the line runs dry they are gathered again, more of them each time.
 * Counted in samples: pieces laid end to end by a sum of seconds would click. Shared with the web page.
 */
export const MUSIC_LEAD = {
  /** Gathered at first, in seconds: Atlas stands still again and again while it opens a large map, and sends little then. */
  first: 1.9,
  /** And at most, on a line that keeps running dry. */
  most: 4,
  growth: 1.6,
  /** More than this beyond the lead is a heap that came after a stall: it is let go, so the music stays near the GM's. */
  over: 3,
  /** The time a browser needs to start a piece. */
  start: 0.05,
} as const;

export interface Placed<T> { piece: T; /** The sample it starts at. */ at: number }

export class MusicSchedule<T extends { frames: number }> {
  private held: T[] = [];
  private heldFrames = 0;
  private gathering = true;
  private next = 0;

  /** `lead`: what an earlier schedule came to need on this line. */
  constructor(private readonly rate: number, private lead: number = MUSIC_LEAD.first) {}

  /** How much it gathers now, in seconds. */
  get needs(): number { return this.lead; }

  /** The sample the last piece ends at. */
  get end(): number { return this.next; }

  /** What to start, and when, now that `piece` came; `now` is the sample playing. */
  put(piece: T, now: number): Array<Placed<T>> {
    if (!this.gathering && this.next < now) {
      this.gathering = true;
      this.lead = Math.min(this.lead * MUSIC_LEAD.growth, MUSIC_LEAD.most);
    }
    if (!this.gathering) return this.next - now > (this.lead + MUSIC_LEAD.over) * this.rate ? [] : [this.place(piece)];
    this.held.push(piece);
    this.heldFrames += piece.frames;
    return this.heldFrames < this.lead * this.rate ? [] : this.release(now);
  }

  /** The stream ended: what was gathered is played, however little. */
  rest(now: number): Array<Placed<T>> {
    return this.held.length > 0 ? this.release(now) : [];
  }

  /** Another stream follows: gathered anew, though nothing ran dry. */
  renew(): void {
    this.held = [];
    this.heldFrames = 0;
    this.gathering = true;
  }

  private release(now: number): Array<Placed<T>> {
    const pieces = this.held;
    this.held = [];
    this.heldFrames = 0;
    this.gathering = false;
    this.next = Math.max(this.next, Math.ceil(now + MUSIC_LEAD.start * this.rate));
    return pieces.map((piece) => this.place(piece));
  }

  private place(piece: T): Placed<T> {
    const at = this.next;
    this.next += piece.frames;
    return { piece, at };
  }
}
