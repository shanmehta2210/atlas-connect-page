import { describe, expect, it } from 'vitest';
import { stockValuesApi } from '../../../src/connect/stockValues';

function world(over: Record<string, unknown> = {}) {
  const tokens: Record<string, Record<string, unknown>> = {
    hero: { id: 'hero', kind: 'character', resources: { hope: { current: 6, max: 6, note: 'kept' }, luck: { current: 1, max: 3 } } }, fresh: { id: 'fresh', kind: 'character' }, crate: { id: 'crate', kind: 'item' },
  };
  const steps: unknown[] = [];
  const state: Record<string, unknown> = {
    mapPath: 'maps/a.atlasmap', mapLoaded: true, isMapLoading: false, objects: { tokens },
    updateToken: (id: string, changes: Record<string, unknown>) => { steps.push([id, changes]); tokens[id] = { ...tokens[id], ...changes }; },
    ...over,
  };
  const api = stockValuesApi({ view: (id) => (id === 'v1' ? { atlasStore: { getState: () => state } } : null) });
  return { tokens, steps, write: (id: string, values: Record<string, { current: number; max: number }>, view = 'v1', map = 'maps/a.atlasmap') => api.write(view, map, id, values), holds: (id: string, view = 'v1', map = 'maps/a.atlasmap') => api.holds(view, map, id) };
}

describe("a token's values in a stock Atlas's store", () => {
  it('are written as one step, beside the ones it keeps besides', () => {
    const w = world();
    expect(w.write('hero', { hope: { current: 4, max: 6 }, stress: { current: 1, max: 5 } })).toBe(true);
    expect(w.steps).toEqual([['hero', { resources: { hope: { current: 4, max: 6, note: 'kept' }, luck: { current: 1, max: 3 }, stress: { current: 1, max: 5 } } }]]);
    expect(w.write('fresh', { hope: { current: 5, max: 6 } })).toBe(true);
    expect(w.tokens.fresh!.resources).toEqual({ hope: { current: 5, max: 6 } });
  });

  it('make no step where they are the same already', () => {
    const w = world();
    expect(w.write('hero', { hope: { current: 6, max: 6 } })).toBe(true);
    expect(w.steps).toEqual([]);
  });

  it('are not written on a map the view does not hold or is still reading, nor on what is no character', () => {
    const w = world();
    expect([w.holds('hero'), w.holds('hero', 'gone'), w.holds('hero', 'v1', 'maps/b.atlasmap'), w.holds('crate'), w.holds('nobody'), w.holds('__proto__')]).toEqual([true, false, false, false, false, false]);
    expect(w.write('hero', { hope: { current: 1, max: 6 } }, 'v1', 'maps/b.atlasmap')).toBe(false);
    for (const over of [{ isMapLoading: true }, { mapLoaded: false }, { updateToken: undefined }, { objects: null }]) expect(world(over).write('hero', { hope: { current: 1, max: 6 } })).toBe(false);
    expect(w.steps).toEqual([]);
  });
});
