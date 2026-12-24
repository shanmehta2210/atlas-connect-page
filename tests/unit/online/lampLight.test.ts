import { describe, expect, it } from 'vitest';
import type { PlayerLamp, PlayerLight } from '../../../src/app/online/scene/sceneTypes';
import { easedShare, lampLevel, LIGHT_PICTURE_SIDE, lightPicture, REMEMBERED, rememberedLook, type LightPicture } from '../../../src/app/online/view/lampLight';

const MAP = { width: 400, height: 300 };
const DARK: PlayerLight = { ambient: [0.1, 0.1, 0.1] };
const box = (x: number, y: number, half: number): number[] => [x - half, y - half, x + half, y - half, x + half, y + half, x - half, y + half];
const lamp = (x: number, y: number, extra: Partial<PlayerLamp> = {}): PlayerLamp => ({ x, y, bright: 50, dim: 100, color: [1, 1, 1], reach: box(x, y, 100), ...extra });
const at = (picture: LightPicture, which: 'dim' | 'lift' | 'wash', x: number, y: number): number[] => [...(picture[which] ?? []).slice((y * picture.width + x) * 4, (y * picture.width + x) * 4 + 4)];
/** The linear light a pixel stands for. */
const lightAt = (picture: LightPicture, x: number, y: number): number => (at(picture, 'dim', x, y)[0]! / 255) ** 2.2;

describe("a lamp's light on the players' page", () => {
  it("falls off as Atlas's: bright, a soft knee, dim, and nothing at the end of its reach", () => {
    const own = { bright: 100, dim: 200 };
    // Past the glow round the flame (a quarter of the bright radius): Atlas's 1.25 and 0.4, half-way between at the bright radius.
    expect(lampLevel(own, 75)).toBeCloseTo(1.046 + 0.0089, 2);
    expect(lampLevel(own, 100)).toBeCloseTo(0.825, 2);
    expect(lampLevel(own, 200)).toBe(0);
    expect(lampLevel(own, 0)).toBeCloseTo(1.25 + 0.8, 3);
    for (let distance = 0; distance < 200; distance += 5) expect(lampLevel(own, distance + 5)).toBeLessThanOrEqual(lampLevel(own, distance));
    // A candle that is dim all the way fades all the way.
    expect(lampLevel({ bright: 0, dim: 100 }, 50)).toBeLessThan(0.4);
  });

  it('adds lamps up as an eye does: two alike a quarter brighter than one, any number never more than a third or so', () => {
    expect(easedShare(1, 1)).toBe(1);
    expect(easedShare(1, 2) * 2).toBeCloseTo(1.26, 2);
    expect(easedShare(1, 1000) * 1000).toBeLessThan(1.351);
    expect(easedShare(0, 0)).toBe(0);
  });

  it('leaves the room dark, lights the pool, and glows brighter than the map at the flame', () => {
    const picture = lightPicture(DARK, [lamp(200, 150)], MAP);
    expect([picture.width, picture.height]).toEqual([400, 300]);
    expect(lightAt(picture, 10, 10)).toBeCloseTo(0.1, 1);
    // 0.1 of the room and 0.9 times the lamp's level there.
    expect(lightAt(picture, 280, 150)).toBeCloseTo(0.1 + 0.9 * lampLevel({ bright: 50, dim: 100 }, 80), 1);
    expect(at(picture, 'dim', 200, 150)).toEqual([255, 255, 255, 255]);
    expect(at(picture, 'lift', 200, 150)[0]).toBeGreaterThan(160);
    expect(at(picture, 'lift', 10, 10)).toEqual([128, 128, 128, 255]);
  });

  it('stops at the walls and keeps the colour of the flame', () => {
    const wall = lamp(200, 150, { color: [1, 0.5, 0.2], reach: [100, 50, 220, 50, 220, 250, 100, 250] });
    const picture = lightPicture(DARK, [wall], MAP);
    const [r, g, b] = at(picture, 'dim', 170, 200) as [number, number, number];
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(at(picture, 'dim', 230, 150)).toEqual(at(picture, 'dim', 390, 290));
    // The edge of the shadow is soft: between the two.
    expect(at(picture, 'dim', 219, 170)[0]).toBeLessThan(at(picture, 'dim', 216, 170)[0]!);
    expect(at(picture, 'dim', 220, 170)[0]).toBeGreaterThan(at(picture, 'dim', 222, 170)[0]!);
  });

  it('never blackens floor players are shown, and keeps more of what they see without light', () => {
    const none: PlayerLight = { ambient: [0, 0, 0] };
    expect(lightAt(lightPicture(none, [], MAP), 5, 5)).toBeCloseTo(0.02, 2);
    expect(lightPicture(none, [], MAP).lift).toBeNull();
    // Where the party remembers what it saw, no darker than that.
    expect(lightAt(lightPicture({ ...none, past: [] }, [], MAP), 5, 5)).toBeCloseTo(REMEMBERED.light, 2);
    expect(lightAt(lightPicture({ ...none, beyond: true }, [], MAP), 5, 5)).toBeCloseTo(0.25, 1);
    // Raised, a blue night stays blue.
    const [r, , b] = at(lightPicture({ ambient: [0, 0, 0.02] }, [], MAP), 'dim', 5, 5) as [number, number, number];
    expect(b).toBeGreaterThan(r);
  });

  it('greys floor in sight as far as no light falls on it, down to how floor that is remembered looks', () => {
    const dark = lightPicture({ ambient: [0, 0, 0], past: [] }, [lamp(200, 150)], MAP);
    const [tone] = at(dark, 'dim', 5, 5);
    expect(rememberedLook()).toEqual({ dim: `rgb(${tone}, ${tone}, ${tone})`, lift: 'rgb(128, 128, 128)', wash: `rgba(128, 128, 128, ${REMEMBERED.greyed})` });
    expect(at(dark, 'wash', 5, 5)[3]).toBe(Math.round(255 * REMEMBERED.greyed));
    expect(at(dark, 'wash', 200, 150)[3]).toBe(0);
    // Towards the edge of the light it fades from one to the other.
    const rim = at(dark, 'wash', 290, 150)[3]!;
    expect(rim).toBeGreaterThan(0);
    expect(rim).toBeLessThan(Math.round(255 * REMEMBERED.greyed));
    expect(lightPicture({ ambient: [0.5, 0.5, 0.5] }, [], MAP).wash).toBeNull();
  });

  it('lights an ambient zone its own way, later zones over earlier', () => {
    const light: PlayerLight = { ambient: [0.1, 0.1, 0.1], zones: [{ ambient: [1, 1, 1], area: box(100, 100, 60) }, { ambient: [0.4, 0.4, 0.4], area: box(100, 100, 20) }] };
    const picture = lightPicture(light, [], MAP);
    expect(lightAt(picture, 60, 100)).toBeCloseTo(1, 2);
    expect(lightAt(picture, 100, 100)).toBeCloseTo(0.4, 1);
    expect(lightAt(picture, 300, 100)).toBeCloseTo(0.1, 1);
    expect(picture.lift).toBeNull();
  });

  it('spreads a broad light round its middle, and draws a big map no larger than it needs', () => {
    const broad = lightPicture(DARK, [lamp(200, 150, { breadth: 60, reach: box(200, 150, 145) })], MAP);
    expect(lightAt(broad, 255, 150)).toBe(1);
    const big = lightPicture(DARK, [], { width: 9000, height: 3000 });
    expect([big.width, big.height]).toEqual([LIGHT_PICTURE_SIDE, Math.round(LIGHT_PICTURE_SIDE / 3)]);
  });
});
