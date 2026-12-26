import { describe, expect, it } from 'vitest';
import { createTokensLayer } from '../../../src/app/online/view/layers/tokensLayer';
import { HitJolts, JOLT_MS, joltAt } from '../../../src/app/online/view/layers/hitJolts';
import { decodedImage, frame, RecordingSurface } from './recordingSurface';
import { playerScene, playerToken } from './sceneFixtures';

describe('a hit', () => {
  it('swings a token to both sides, less and less, and is over after its time', () => {
    const shifts = Array.from({ length: 40 }, (_, i) => joltAt(i / 40).shift);
    expect(Math.min(...shifts)).toBeLessThan(-0.03);
    expect(Math.max(...shifts)).toBeGreaterThan(0.03);
    expect(Math.max(...shifts.slice(30).map(Math.abs))).toBeLessThan(0.01);
    expect(joltAt(0).flush).toBeGreaterThan(joltAt(0.5).flush);
    expect([joltAt(1), joltAt(-1)]).toEqual([{ shift: 0, flush: 0 }, { shift: 0, flush: 0 }]);
  });

  it('plays when the count grows: not for a token first seen, one that comes back, another scene, or with less motion', () => {
    let time = 0;
    let still = false;
    const jolts = new HitJolts(() => time, () => still);
    const see = (hits: number | null, scene = 'a'): boolean => {
      jolts.begin(scene);
      if (hits !== null) jolts.frame('wolf', hits);
      jolts.end();
      return jolts.animating();
    };
    expect(see(3)).toBe(false);
    expect(see(4)).toBe(true);
    time += JOLT_MS;
    expect(see(4)).toBe(false);
    expect(see(null)).toBe(false);
    expect(see(7)).toBe(false);
    // The GM's count began anew.
    expect(see(0)).toBe(false);
    expect(see(1)).toBe(true);
    expect(see(9, 'b')).toBe(false);
    still = true;
    expect(see(10, 'b')).toBe(false);
  });

  it("moves the token's art and ring, not its bars, and flushes framed art only", () => {
    let time = 0;
    const art = decodedImage(100, 100);
    const layer = createTokensLayer({ now: () => time, reducedMotion: () => false });
    const draw = (hits: number, ring: string | null = '#ffffff'): RecordingSurface => {
      const surface = new RecordingSurface();
      layer.draw(surface, frame({ ...playerScene({ tokens: { t1: playerToken({ hits, ring, name: 'Wolf' }) } }), initiative: null }, { images: (id) => (id === 'asset-1' ? art : null) }));
      return surface;
    };
    const rest = draw(0);
    draw(1);
    expect(layer.animating!()).toBe(true);
    time = JOLT_MS / 12;
    const hit = draw(1);
    const ringOf = (surface: RecordingSurface): number => (surface.ops('tokenRing')[0] as { x: number }).x;
    expect(ringOf(hit)).toBeLessThan(ringOf(rest));
    expect(hit.ops('circle').filter((call) => JSON.stringify(call).includes('#c81e1e'))).toHaveLength(1);
    expect(hit.ops('text')).toEqual(rest.ops('text'));
    expect(draw(1, null).ops('circle').filter((call) => JSON.stringify(call).includes('#c81e1e'))).toHaveLength(0);
    time = JOLT_MS;
    expect(draw(1).calls).toEqual(rest.calls);
    expect(layer.animating!()).toBe(false);
  });
});
