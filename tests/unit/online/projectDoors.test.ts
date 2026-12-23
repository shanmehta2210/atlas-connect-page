import { describe, expect, it } from 'vitest';
import { decodeControl, encodeControl } from '../../../src/app/online/protocol';
import { applyPatch, diffScenes } from '../../../src/app/online/scene/sceneDiff';
import { SCENE_LIMITS } from '../../../src/app/online/scene/sceneLimits';
import { MAP, project, projectLit, ready, scene, UNLIT } from './lightingFixtures';
import { playerScene, snapshotOf } from './sceneFixtures';

/** A door in the wall that runs from the top to the bottom at x = 300, a cell wide. */
const door = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: 'wall', type: 'door', p1: { x: 300, y: 365 }, p2: { x: 300, y: 435 }, ...over });
const walls = (...list: Array<{ id: string }>) => ({ walls: Object.fromEntries(list.map((wall) => [wall.id, wall])) }) as never;
const plain = (...list: Array<{ id: string }>) => snapshotOf({ mapSize: MAP, objects: { tokens: {}, texts: {}, drawings: {}, fog: {}, ...(walls(...list) as object) } as never });

describe('the doors players are sent', () => {
  it('are the ordinary ones, by their middle and whether they stand open: never a wall, a secret door, or that one is locked', () => {
    const sent = project(plain(
      door('d-shut'), door('d-open', { p1: { x: 500, y: 100 }, p2: { x: 570, y: 100 }, closed: false }), door('d-locked', { p1: { x: 700, y: 100 }, p2: { x: 770, y: 100 }, closed: true, locked: true }),
      door('w', { type: 'solid' }), door('s-shut', { type: 'secret-door' }), door('s-open', { type: 'secret-door', closed: false }),
    ), null);
    expect(sent.doors).toEqual([
      { id: 'd-locked', x: 735, y: 100, open: false }, { id: 'd-open', x: 535, y: 100, open: true }, { id: 'd-shut', x: 300, y: 400, open: false },
    ]);
    expect(JSON.stringify(sent)).not.toMatch(/locked"?:|s-shut|s-open|secret/);
  });

  it('of a lit scene are those beside a floor players see, from either side, though the darkness covers the wall itself', () => {
    const state = scene({}, walls(door('d')) as never);
    // What the hero sees ends at the wall: its cells are dark (a cell is 8 pixels, the wall runs through the one from 296).
    expect(projectLit(state, ready({ hero: 'seen' }, (x) => x < 296)).doors).toEqual([{ id: 'd', x: 300, y: 400, open: false }]);
    expect(projectLit(state, ready({ hero: 'seen' }, (x) => x > 304)).doors).toHaveLength(1);
    // Nothing near the door is seen: it is not told, nor that there is one.
    expect(projectLit(state, ready({ hero: 'seen' }, (x) => x < 200)).doors).toEqual([]);
    expect(projectLit(state, ready({}, () => false)).doors).toEqual([]);
    // Dynamic lighting off: as without lighting.
    expect(projectLit(state, UNLIT).doors).toHaveLength(1);
  });

  it('are left out under the fog of war, and none is told while the lighting cannot be read', () => {
    const fog = { f: { id: 'f', type: 'rectangle', erase: false, order: 1, x: 200, y: 300, width: 200, height: 200 } };
    const state = snapshotOf({ mapSize: MAP, objects: { tokens: {}, texts: {}, drawings: {}, fog, ...(walls(door('d'), door('e', { p1: { x: 700, y: 100 }, p2: { x: 770, y: 100 } })) as object) } as never });
    expect(project(state, null).doors?.map(({ id }) => id)).toEqual(['e']);
    expect(project(scene({}, walls(door('d')) as never), null).doors).toEqual([]);
  });

  it('are absent where the scene carries no walls at all, and capped', () => {
    expect('doors' in project(snapshotOf({ mapSize: MAP }), null)).toBe(false);
    expect(project(plain(), null).doors).toEqual([]);
    const many = Array.from({ length: SCENE_LIMITS.doors + 5 }, (_, index) => door(`d${index}`));
    expect(project(plain(...many), null).doors).toHaveLength(SCENE_LIMITS.doors);
  });

  it('skip a wall that is not well formed', () => {
    const bad = [door('a', { p1: null }), door('b', { p2: { x: 'no', y: 1 } }), door('c', { p1: { x: 1e12, y: 0 }, p2: { x: 1e12, y: 9 } })];
    expect(project(plain(...bad), null).doors).toEqual([]);
  });

  it('travel as a scene field: a door that opens is a patch, and a malformed one fails the scene', () => {
    const before = playerScene({ doors: [{ id: 'd', x: 1, y: 2, open: false }] });
    const after = playerScene({ doors: [{ id: 'd', x: 1, y: 2, open: true }] });
    const patch = diffScenes(before, after)!;
    expect(patch).toEqual({ set: { doors: after.doors }, upsert: {}, remove: {} });
    expect(applyPatch(before, patch)).toEqual(after);
    const kind = (doors: unknown) => decodeControl(encodeControl({ v: 1, type: 'scene-patch', seq: 1, set: { doors }, upsert: {}, remove: {} } as never)).kind;
    expect(kind(after.doors)).toBe('message');
    expect(kind([{ id: 'd', x: 1, y: 2 }])).toBe('invalid');
    expect(kind([{ id: '__proto__', x: 1, y: 2, open: true }])).toBe('invalid');
  });
});
