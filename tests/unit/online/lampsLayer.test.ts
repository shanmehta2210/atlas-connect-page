import { describe, expect, it } from 'vitest';
import type { PlayerLamp, PlayerScene } from '../../../src/app/online/scene/sceneTypes';
import { LampsLayer } from '../../../src/app/online/view/layers/lampsLayer';
import { CONTROLLED_RING_COLOR, createTokensLayer } from '../../../src/app/online/view/layers/tokensLayer';
import { decodedImage, frame, RecordingSurface } from './recordingSurface';
import { playerScene, playerToken } from './sceneFixtures';

const torch: PlayerLamp = { x: 300, y: 300, bright: 100, dim: 200, color: [1, 0.6, 0.3], reach: [100, 100, 500, 100, 500, 500, 100, 500] };
const lit = (overrides: Partial<PlayerScene> = {}): PlayerScene => playerScene({ light: { ambient: [0.1, 0.1, 0.1] }, lamps: { torch }, ...overrides });

describe('the light layer', () => {
  it('draws nothing while the scene tells no light', () => {
    const surface = new RecordingSurface();
    new LampsLayer().draw(surface, frame(playerScene()));
    new LampsLayer().draw(surface, frame(lit({ light: null })));
    new LampsLayer().draw(surface, frame(lit({ map: { asset: null, width: 0, height: 0, cellSize: 70 } })));
    expect(surface.calls).toEqual([]);
    expect(surface.layers).toEqual([]);
  });

  it('works the light out once, lays it over the whole map, and again only when it changed', () => {
    const surface = new RecordingSurface();
    const layer = new LampsLayer();
    const scene = lit();
    layer.draw(surface, frame(scene));
    layer.draw(surface, frame({ ...scene, tokens: {} }, { zoom: 2 }));
    expect(layer.paints).toBe(1);
    expect(surface.ops('light')).toEqual([{ op: 'light', dim: 1, lift: 2, x: 0, y: 0, width: 1000, height: 800 }, { op: 'light', dim: 1, lift: 2, x: 0, y: 0, width: 1000, height: 800 }]);
    layer.draw(surface, frame({ ...scene, lamps: { torch: { ...torch, x: 340 } } }));
    expect(layer.paints).toBe(2);
    expect(surface.layers.map(({ released }) => released)).toEqual([true, true, false, false]);
    // The light went out: its pictures go.
    layer.draw(surface, frame({ ...scene, light: null }));
    expect(surface.layers.every(({ released }) => released)).toBe(true);
  });

  it("falls on the tokens, and not on whose they are nor on what is read off them", () => {
    const art = decodedImage(100, 100);
    const surface = new RecordingSurface();
    const scene = lit({ tokens: { t1: playerToken({ name: 'Hero' }) }, initiative: null });
    const layer = createTokensLayer({ light: new LampsLayer() });
    layer.draw(surface, frame(scene, { images: () => art, overlay: { controlled: new Set(['t1']), positions: new Map() } }));
    const order = surface.calls.map((call) => (call.op === 'circle' && call.style.stroke === CONTROLLED_RING_COLOR ? 'own ring' : call.op));
    expect(order.indexOf('tokenRing')).toBeLessThan(order.indexOf('light'));
    expect(order.indexOf('light')).toBeLessThan(order.indexOf('own ring'));
    expect(order.lastIndexOf('text')).toBeGreaterThan(order.indexOf('light'));
    layer.dispose!();
    expect(surface.layers.every(({ released }) => released)).toBe(true);
  });
});
