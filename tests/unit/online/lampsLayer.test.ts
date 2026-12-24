import { describe, expect, it } from 'vitest';
import type { PlayerLamp, PlayerScene } from '../../../src/app/online/scene/sceneTypes';
import type { FloorPaint, PaintedFloor } from '../../../src/app/online/view/floorPainter';
import { rememberedLook } from '../../../src/app/online/view/lampLight';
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
    expect(surface.ops('light')).toEqual([{ op: 'light', dim: 1, lift: 2, wash: null, x: 0, y: 0, width: 1000, height: 800 }, { op: 'light', dim: 1, lift: 2, wash: null, x: 0, y: 0, width: 1000, height: 800 }]);
    layer.draw(surface, frame({ ...scene, lamps: { torch: { ...torch, x: 340 } } }));
    expect(layer.paints).toBe(2);
    expect(surface.layers.map(({ released }) => released)).toEqual([true, true, false, false]);
    // The light went out: its pictures go.
    layer.draw(surface, frame({ ...scene, light: null }));
    expect(surface.layers.every(({ released }) => released)).toBe(true);
  });

  it('lays what is only remembered over copies of the light, without working it out again', () => {
    const surface = new RecordingSurface();
    const layer = new LampsLayer();
    const scene = lit();
    const past = (left: number): PlayerScene => ({ ...scene, light: { ...scene.light!, past: [left, 0, 1000, 0, 1000, 800, left, 800] } });
    layer.draw(surface, frame({ ...scene, light: { ...scene.light!, past: [] } }));
    layer.draw(surface, frame(past(600)));
    layer.draw(surface, frame(past(500)));
    expect([layer.paints, surface.layers.length]).toEqual([1, 7]);
    expect(surface.ops('light').map(({ dim, lift, wash }) => [dim, lift, wash])).toEqual([[1, 2, 3], [5, 6, 7], [5, 6, 7]]);
    const [, , , mask, dim, , wash] = surface.layers;
    expect(mask!.ops('paths').map(({ paths, style }) => [paths[0]![0]!.x, style.fill])).toEqual([[600, '#ffffff'], [500, '#ffffff']]);
    const drawn = dim!.calls.map((call) => (call.op === 'drawLayer' ? call.layer : call.op === 'paths' ? [call.paths[0]![0]!.x, call.style.fill] : call.op));
    expect(drawn.slice(-3)).toEqual([1, 'camera', [500, rememberedLook().dim]]);
    expect(wash!.ops('paths').slice(-2).map(({ style }) => style)).toEqual([{ fill: '#000000', erase: true }, { fill: rememberedLook().wash }]);
    // Nothing is only remembered any more: the light as it is.
    layer.draw(surface, frame({ ...scene, light: { ...scene.light!, past: [] } }));
    expect([layer.paints, surface.ops('light').at(-1)!.dim, surface.layers.map(({ released }) => released)]).toEqual([1, 1, [false, false, false, false, true, true, true]]);
  });

  it('has the floor painted lit where it can, again only when the light or the picture is another, and lights the tokens with what comes with it', () => {
    const surface = new RecordingSurface();
    const asked: FloorPaint[] = [];
    const painted = { floor: decodedImage(8, 8).image, shade: decodedImage(4, 4).image, lift: decodedImage(4, 4).image } as unknown as PaintedFloor;
    let works = true;
    const layer = new LampsLayer({ painter: () => ({ paint: (paint) => { asked.push(paint); return works ? painted : null; }, dispose: () => undefined }) });
    const [map, other] = [decodedImage(100, 80).image, decodedImage(100, 80).image];
    const scene = lit();
    for (const zoom of [1, 2]) {
      expect(layer.floor(surface, frame(scene, { zoom }), map)).toBe(painted.floor);
      layer.draw(surface, frame(scene, { zoom }));
    }
    expect([asked.length, surface.ops('shade').length, surface.ops('light').length]).toEqual([1, 2, 0]);
    expect(asked[0]).toMatchObject({ image: map, matrix: [1, 0, 0, 1, 0, 0], past: null, beyond: 0 });
    layer.floor(surface, frame(scene), other);
    layer.floor(surface, frame({ ...scene, map: { ...scene.map, matrix: [500, 0, 0, 400, 100, 80] } }), other);
    expect(asked.map(({ matrix }) => matrix).at(-1)).toEqual([0.5, 0, 0, 0.5, 0.1, 0.1]);
    // An animated map plays as it is, and so does any map no floor could be painted of: the light's pictures lie over it.
    expect(layer.floor(surface, frame(scene), null)).toBeNull();
    layer.draw(surface, frame(scene));
    works = false;
    expect(layer.floor(surface, frame(scene), map)).toBeNull();
    layer.draw(surface, frame(scene));
    expect([surface.ops('shade').length, surface.ops('light').length]).toEqual([2, 2]);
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
