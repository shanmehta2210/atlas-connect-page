import { describe, expect, it } from 'vitest';
import type { FogOperation } from '@atlas-vtt/api-types';
import { decodeControl, encodeControl } from '../../../src/app/online/protocol';
import { projectLight } from '../../../src/app/online/scene/projectLight';
import { applyPatch, diffScenes } from '../../../src/app/online/scene/sceneDiff';
import { SCENE_LIMITS } from '../../../src/app/online/scene/sceneLimits';
import { byteLength, MESSAGE_BUDGET_BYTES } from '../../../src/app/online/scene/sceneMessages';
import type { PlayerLamp } from '../../../src/app/online/scene/sceneTypes';
import { isPlayerLamp, isPlayerSceneBody, isScenePatchBody } from '../../../src/app/online/scene/sceneValidation';
import { PENDING, projectLit, ready, scene, UNLIT } from './lightingFixtures';
import { playerScene, sceneBody } from './sceneFixtures';

const disc = (x: number, y: number, radius: number, corners = 200) => Array.from({ length: corners }, (_, at) => ({
  x: x + radius * Math.cos((2 * Math.PI * at) / corners), y: y + radius * Math.sin((2 * Math.PI * at) / corners),
}));
/** A lamp as Atlas's reader answers it, shining on one place players see: its own. */
const lamp = (key: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  key, x, y, bright: 70, dim: 140, tint: [1, 0.61, 0.34], intensity: 1, animation: 'torch', reach: disc(x, y, 140), on: [x, y], ...extra,
});
const lightOf = (lamps: unknown[], extra: Record<string, unknown> = {}) => ({ ambient: 0.1, color: null, zones: [], beyond: false, lamps, ...extra });
const everywhere = (): boolean => true;
const SEEN = ready({ hero: 'seen' }, (x) => x < 500);
/** `SEEN` from a reader that tells the light as well. */
const lit = (light: unknown): typeof SEEN => ({ ...SEEN, light }) as unknown as typeof SEEN;

describe('the light of a lit scene for players', () => {
  it('is told in plain numbers: the ambient light, and each lamp with its colour, its reach and an id that is not the GM\'s', () => {
    const { light, lamps } = projectLight(lightOf([lamp('token:tok_hidden_1', 200.123, 300, { intensity: 0.5 })], { color: '#ff8000', beyond: true }), everywhere);
    expect(light).toEqual({ ambient: [0.1, 0.022, 0], beyond: true });
    const [[id, told]] = Object.entries(lamps) as [[string, PlayerLamp]];
    expect(id).toMatch(/^lamp-[0-9a-z]+$/);
    expect(JSON.stringify(lamps)).not.toContain('hidden');
    expect(told).toMatchObject({ x: 200.1, y: 300, bright: 70, dim: 140, color: [0.5, 0.305, 0.17] });
    expect(told).not.toHaveProperty('breadth');
    expect(isPlayerLamp(told)).toBe(true);
    // A circle of 200 corners needs a fraction of them to look round.
    expect(told.reach.length / 2).toBeLessThan(40);
    for (let at = 0; at < told.reach.length; at += 2) expect(Math.abs(Math.hypot(told.reach[at]! - 200, told.reach[at + 1]! - 300) - 140)).toBeLessThan(2.5);
    // The same lamp keeps its id wherever it goes.
    expect(Object.keys(projectLight(lightOf([lamp('token:tok_hidden_1', 900, 10)]), everywhere).lamps)).toEqual([id]);
  });

  it('tells where the floor is only remembered as one outline, empty for nowhere just now, and none that does not hold together', () => {
    const cells = Uint8Array.from({ length: 100 }, (_, at) => (at % 10 >= 5 ? 1 : 0));
    const { light } = projectLight(lightOf([], { past: { cellSize: 8, cols: 10, rows: 10, cells } }), everywhere);
    expect(light!.past).toEqual([40, 0, 80, 0, 80, 80, 40, 80, 40, 0]);
    for (const past of [null, 5, { cellSize: 8, cols: 10, rows: 9, cells }, { cellSize: 0, cols: 10, rows: 10, cells }, { cellSize: 8, cols: 10, rows: 10, cells: [...cells] }]) {
      expect(projectLight(lightOf([], { past }), everywhere).light).not.toHaveProperty('past');
    }
    expect(projectLight(lightOf([], { past: { cellSize: 8, cols: 10, rows: 10, cells: new Uint8Array(100) } }), everywhere).light!.past).toEqual([]);
    // However ragged, never more corners than a page takes.
    const ragged = Uint8Array.from({ length: 200 * 200 }, (_, at) => ((at % 200) + Math.floor(at / 200)) % 2);
    const told = projectLight(lightOf([], { past: { cellSize: 8, cols: 200, rows: 200, cells: ragged } }), everywhere).light!;
    expect(told.past!.length).toBeLessThanOrEqual(2 * SCENE_LIMITS.pastCorners);
    expect(isPlayerSceneBody(sceneBody(playerScene({ light: told, lamps: {} })))).toBe(true);
    expect(isPlayerSceneBody(sceneBody(playerScene({ light: { ...told, past: [1, 2, 3] }, lamps: {} })))).toBe(false);
  });

  it('leaves out a lamp whose light falls only where the GM\'s fog lies', () => {
    const answer = lightOf([lamp('light:a', 200, 300, { on: [200, 300, 260, 300] }), lamp('light:b', 700, 300)]);
    expect(Object.values(projectLight(answer, (x) => x < 250).lamps).map(({ x }) => x)).toEqual([200]);
    expect(projectLight(answer, () => false).lamps).toEqual({});
    const fog: Record<string, FogOperation> = { f: { id: 'f', kind: 'fog', type: 'rectangle', timestamp: 1, isErasing: false, x: 0, y: 0, width: 250, height: 800 } as FogOperation };
    const projected = projectLit(scene({ ambient: 0.1 }, { fog }), lit(lightOf([lamp('light:a', 200, 300), lamp('light:c', 400, 300)])));
    expect(Object.values(projected.lamps!).map(({ x }) => x)).toEqual([400]);
  });

  it('reads an answer closed: what is no lamp, no zone or no light at all is left out', () => {
    for (const answer of [null, 7, {}, { ambient: 0.1 }, { ambient: 'x', lamps: [] }]) expect(projectLight(answer, everywhere)).toEqual({ light: null, lamps: {} });
    const { light, lamps } = projectLight(lightOf([null, 'lamp', lamp('a', NaN, 0), lamp('b', 0, 0, { tint: [1, 1] }), lamp('c', 0, 0, { reach: [{ x: 1, y: 1 }] }), lamp('d', 0, 0, { on: [] }), { ...lamp('e', 0, 0), key: 5 }], {
      color: 'red; background: url(x)', ambient: 7, zones: [{ ambient: 0.5, color: '#0000ff', polygon: disc(100, 100, 50, 4), on: [100, 100] }, { ambient: 0.5, color: '#0000ff', polygon: disc(100, 100, 50, 4) }, { ambient: 1, color: null, polygon: [] }, null],
    }), everywhere);
    expect(lamps).toEqual({});
    expect(light).toEqual({ ambient: [1, 1, 1], zones: [{ ambient: [0, 0, 0.5], area: [150, 100, 100, 150, 50, 100, 100, 50] }] });
  });

  it('stays well under one message, however many lamps and corners there are', () => {
    const ragged = (x: number, y: number) => disc(x, y, 4000, 400).map((point, at) => ({ x: point.x + (at % 2 ? 900 : 0), y: point.y }));
    const answer = lightOf(Array.from({ length: 300 }, (_, at) => lamp(`light:${at}`, 90_000 + at, 90_000, { reach: ragged(90_000, 90_000), on: Array.from({ length: 2 + 2 * at }, () => 1) })), {
      zones: Array.from({ length: 90 }, () => ({ ambient: 0.5, color: null, polygon: ragged(90_000, 90_000), on: [1, 1] })),
    });
    const told = projectLight(answer, everywhere);
    expect(Object.keys(told.lamps)).toHaveLength(SCENE_LIMITS.lamps);
    // Of too many, those that light most of what players see.
    expect(Object.values(told.lamps).map(({ x }) => x)).toContain(90_299);
    expect(told.light!.zones).toHaveLength(SCENE_LIMITS.lightZones);
    for (const { reach } of Object.values(told.lamps)) expect(reach.length / 2).toBeLessThanOrEqual(SCENE_LIMITS.lampCorners);
    expect(byteLength(told)).toBeLessThan(MESSAGE_BUDGET_BYTES / 1.5);
  });

  it('tells a light that shines from an area how broad it is', () => {
    const [told] = Object.values(projectLight(lightOf([lamp('a', 300, 300, { surface: disc(300, 300, 40, 12) })]), everywhere).lamps);
    expect(told!.breadth).toBe(40);
  });

  it('is there only on a lit scene that players see, and leaves the rest of it as it was', () => {
    const state = scene({ ambient: 0.1 });
    const without = projectLit(state, SEEN);
    expect(without).not.toHaveProperty('light');
    const projected = projectLit(state, lit(lightOf([lamp('light:a', 200, 300)])));
    const { light, lamps, ...rest } = projected;
    expect(light).toEqual({ ambient: [0.1, 0.1, 0.1] });
    expect(Object.keys(lamps!)).toHaveLength(1);
    expect(rest).toEqual(without);
    expect(projectLit(state, PENDING)).not.toHaveProperty('lamps');
    expect(projectLit(state, UNLIT)).not.toHaveProperty('light');
  });

  it('sends a torch on the move alone, and says so when the light goes out', () => {
    const state = scene({ ambient: 0.1 });
    const before = projectLit(state, lit(lightOf([lamp('light:a', 200, 300), lamp('token:t', 300, 300)])));
    const after = projectLit(state, lit(lightOf([lamp('light:a', 200, 300), lamp('token:t', 340, 300)])));
    const patch = diffScenes(before, after)!;
    expect(patch.set).toEqual({});
    expect(Object.values(patch.upsert.lamps!).map(({ x }) => x)).toEqual([340]);
    expect(applyPatch(before, patch)).toEqual(after);
    // As the page reads it, once it has been through JSON.
    const dark = JSON.parse(JSON.stringify(diffScenes(after, projectLit(state, SEEN)))) as ReturnType<typeof diffScenes>;
    expect(dark!.set).toEqual({ light: null });
    expect(isScenePatchBody(dark as never)).toBe(true);
    expect(applyPatch(after, dark!)).toMatchObject({ light: null, lamps: {} });
  });

  it('passes the page\'s checks, which refuse what is no light', () => {
    const projected = projectLit(scene({ ambient: 0.1 }), lit(lightOf([lamp('light:a', 200, 300)], { zones: [{ ambient: 1, color: null, polygon: disc(1, 1, 9, 5) }] })));
    const snapshot = { v: 1, type: 'scene-snapshot', seq: 1, scene: sceneBody(projected), fogParts: 0, drawingParts: 0 } as const;
    expect(decodeControl(encodeControl(snapshot))).toMatchObject({ kind: 'message' });
    const [id, good] = Object.entries(projected.lamps!)[0]!;
    for (const bad of [{ dim: 0 }, { x: 'here' }, { color: [1, 1] }, { color: [1, 1, -1] }, { reach: [1, 2, 3, 4] }, { reach: Array.from({ length: 600 }, () => 1) }, { breadth: 'wide' }]) {
      expect(isPlayerLamp({ ...good, ...bad })).toBe(false);
      expect(isPlayerSceneBody({ ...sceneBody(projected), lamps: { [id]: { ...good, ...bad } } })).toBe(false);
    }
    const many = Object.fromEntries(Array.from({ length: SCENE_LIMITS.lamps + 1 }, (_, at) => [`lamp-${at}`, good]));
    expect(isPlayerSceneBody({ ...sceneBody(projected), lamps: many })).toBe(false);
    for (const light of [7, {}, { ambient: 0.1 }, { ambient: [0, 0, 2] }, { ambient: [0, 0, 0], zones: [{ ambient: [0, 0, 0], area: [1, 2] }] }]) {
      expect(isPlayerSceneBody({ ...sceneBody(projected), light })).toBe(false);
    }
  });
});
