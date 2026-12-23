import { describe, expect, it } from 'vitest';
import { stockDoorsApi } from '../../../src/connect/stockDoors';

const line = { p1: { x: 0, y: 0 }, p2: { x: 70, y: 0 } };

function world(over: Record<string, unknown> = {}) {
  const walls: Record<string, Record<string, unknown>> = {
    shut: { id: 'shut', type: 'door', ...line }, open: { id: 'open', type: 'door', closed: false, ...line },
    locked: { id: 'locked', type: 'door', locked: true, ...line }, secret: { id: 'secret', type: 'secret-door', ...line }, wall: { id: 'wall', type: 'solid', ...line },
  };
  const toggled: string[] = [];
  const state: Record<string, unknown> = {
    mapPath: 'maps/a.atlasmap', mapLoaded: true, isMapLoading: false, objects: { walls },
    // As Atlas's own store does it: a door without `closed` is closed.
    toggleDoor: (id: string) => { toggled.push(id); walls[id]!.closed = !(walls[id]!.closed ?? true); },
    ...over,
  };
  const api = stockDoorsApi({ view: (id) => (id === 'v1' ? { atlasStore: { getState: () => state } } : null) });
  return { walls, toggled, set: (id: string, open: boolean, view = 'v1', map = 'maps/a.atlasmap') => api.set(view, map, id, open) };
}

describe("doors in a stock Atlas's store", () => {
  it('turn through the action of the store, and only when they stand the other way', () => {
    const w = world();
    expect(w.set('shut', true)).toBe('done');
    expect(w.set('shut', true)).toBe('done');
    expect(w.set('open', false)).toBe('done');
    expect(w.toggled).toEqual(['shut', 'open']);
    expect([w.walls.shut!.closed, w.walls.open!.closed]).toEqual([false, true]);
  });

  it('stay shut when locked, and are no doors when they are walls, secret or gone', () => {
    const w = world();
    expect(w.set('locked', true)).toBe('locked');
    expect(['wall', 'secret', 'gone', '__proto__'].map((id) => w.set(id, true))).toEqual(['no', 'no', 'no', 'no']);
    expect(w.toggled).toEqual([]);
  });

  it('are not touched on a map the view does not hold, is still reading, or a view that is gone', () => {
    expect(world().set('shut', true, 'gone')).toBe('not-held');
    expect(world().set('shut', true, 'v1', 'maps/other.atlasmap')).toBe('not-held');
    expect(world({ isMapLoading: true }).set('shut', true)).toBe('not-held');
    expect(world({ mapLoaded: false }).set('shut', true)).toBe('not-held');
    expect(world({ toggleDoor: undefined }).set('shut', true)).toBe('no');
  });
});
