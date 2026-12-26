import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AtlasSound } from '../../../src/connect/atlasSound';

/** As much of the browser's sound as Atlas's music desk is built of: nodes, and what is connected to what. */
class FakeNode {
  readonly to: FakeNode[] = [];
  constructor(readonly context: FakeContext) {}
  connect(to: FakeNode): FakeNode { this.to.push(to); return to; }
}
class FakeDestination extends FakeNode {}
class FakeLimiter extends FakeNode {
  readonly threshold = { value: -24 };
  readonly knee = { value: 30 };
  readonly ratio = { value: 12 };
  constructor(context: FakeContext, options: { threshold?: number; knee?: number; ratio?: number } = {}) {
    super(context);
    for (const key of ['threshold', 'knee', 'ratio'] as const) this[key].value = options[key] ?? this[key].value;
  }
}
class FakeContext extends EventTarget {
  state = 'running';
  readonly destination = new FakeDestination(this);
  constructor(readonly sampleRate = 48_000) { super(); }
  createGain(): FakeNode { return new FakeNode(this); }
  close(): void { this.state = 'closed'; this.dispatchEvent(new Event('statechange')); }
}
const LIMIT = { threshold: -1, knee: 0, ratio: 20 };

/** Atlas 0.24's desk, connected in its order. */
function desk(context: FakeContext, limit = LIMIT) {
  const [music, ambience, musicLevel, ambienceLevel, master] = Array.from({ length: 5 }, () => context.createGain()) as [FakeNode, FakeNode, FakeNode, FakeNode, FakeNode];
  const limiter = new FakeLimiter(context, limit);
  music.connect(musicLevel);
  ambience.connect(ambienceLevel);
  musicLevel.connect(master);
  ambienceLevel.connect(master);
  master.connect(limiter);
  limiter.connect(context.destination);
  return { music, musicLevel, ambienceLevel, master, limiter };
}

describe("Atlas's music, where others can hear it", () => {
  let sound: AtlasSound;
  let heard: ReturnType<typeof vi.fn<() => void>>;
  const original = FakeNode.prototype.connect;
  beforeEach(() => {
    vi.stubGlobal('AudioNode', FakeNode);
    vi.stubGlobal('AudioDestinationNode', FakeDestination);
    vi.stubGlobal('DynamicsCompressorNode', FakeLimiter);
    sound = new AtlasSound();
    heard = vi.fn<() => void>();
    sound.subscribe(heard);
    sound.start();
  });
  afterEach(() => { sound.stop(); FakeNode.prototype.connect = original; vi.unstubAllGlobals(); });
  const output = (): FakeNode | null => sound.output() as unknown as FakeNode | null;
  /** The node in front of Connect's own limiter. */
  const mixOf = (node: FakeNode): FakeNode => node.to.find((to) => to.to[0] === output())!;

  it("is the mix before the master volume, through a limiter of Connect's own", () => {
    const atlas = desk(new FakeContext());
    expect(heard).toHaveBeenCalledOnce();
    expect(output()).toBeInstanceOf(FakeLimiter);
    expect(output()).not.toBe(atlas.limiter);
    const mix = mixOf(atlas.musicLevel);
    expect(mix).toBeDefined();
    expect(atlas.ambienceLevel.to).toEqual([atlas.master, mix]);
    // What Atlas connected goes where it went.
    expect(atlas.master.to).toEqual([atlas.limiter]);
    expect(atlas.limiter.to).toEqual([atlas.limiter.context.destination]);
    // An echo added later is part of it.
    const echo = atlas.limiter.context.createGain();
    echo.connect(atlas.master);
    expect(echo.to).toEqual([atlas.master, mix]);
  });

  it('is not what the GM tries out, nor any other sound', () => {
    const context = new FakeContext();
    desk(context);
    const table = output();
    desk(context);
    expect(output()).toBe(table);
    desk(new FakeContext(), { threshold: -24, knee: 30, ratio: 12 });
    desk(new FakeContext(44_100));
    const other = new FakeContext();
    other.createGain().connect(other.destination);
    expect(output()).toBe(table);
    expect(heard).toHaveBeenCalledOnce();
  });

  it('goes with its context, and comes with the next', () => {
    const [first, second] = [new FakeContext(), new FakeContext()];
    desk(first);
    desk(second);
    const now = output();
    first.close();
    expect(output()).toBe(now);
    second.close();
    expect(output()).toBeNull();
    desk(new FakeContext());
    expect(output()).not.toBeNull();
  });

  it('is what the speakers get in a desk built otherwise', () => {
    const context = new FakeContext();
    const [one, two] = [context.createGain(), context.createGain()];
    const limiter = new FakeLimiter(context, LIMIT);
    one.connect(limiter);
    two.connect(limiter);
    limiter.connect(context.destination);
    expect(output()).toBe(limiter);
  });

  it('remembers no more of a context than a desk needs', () => {
    const context = new FakeContext();
    const gain = context.createGain();
    for (let i = 0; i < 100; i += 1) context.createGain().connect(gain);
    desk(context);
    expect(output()).toBeNull();
  });

  it('leaves the browser as it was', () => {
    sound.stop();
    expect(FakeNode.prototype.connect).toBe(original);
    desk(new FakeContext());
    expect(output()).toBeNull();
    // Another plugin that came after keeps its own.
    sound.start();
    const watched = FakeNode.prototype.connect;
    const theirs = function (this: FakeNode, to: FakeNode): FakeNode { return watched.call(this, to); };
    FakeNode.prototype.connect = theirs;
    sound.stop();
    expect(FakeNode.prototype.connect).toBe(theirs);
    desk(new FakeContext());
    expect(output()).toBeNull();
  });
});
