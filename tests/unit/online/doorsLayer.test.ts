import { describe, expect, it } from 'vitest';
import { createDoorsLayer, doorAt, doorBadgeRadius, DOOR_REFUSED_MS } from '../../../src/app/online/view/layers/doorsLayer';
import { frame, RecordingSurface } from './recordingSurface';
import { playerScene } from './sceneFixtures';

// A 70-pixel grid.
const scene = playerScene({ doors: [{ id: 'shut', x: 100, y: 100, open: false }, { id: 'open', x: 300, y: 100, open: true }] });

function draw(options: { refused?: { id: string; at: number }; now?: number; still?: boolean; zoom?: number; visible?: { x: number; y: number; width: number; height: number } } = {}) {
  const surface = new RecordingSurface();
  const layer = createDoorsLayer({ refused: () => options.refused ?? null, now: () => options.now ?? 0, still: () => options.still ?? false });
  layer.draw(surface, frame(scene, { zoom: options.zoom ?? 1, ...(options.visible ? { visible: options.visible } : {}) }));
  return { surface, layer, rings: surface.ops('circle').filter(({ style }) => style.stroke).map(({ style }) => style.stroke) };
}

describe('door badges', () => {
  it("are Atlas's: a dark disc in a blue ring at the middle of the door, a shut and an open door told apart", () => {
    const { surface, rings } = draw();
    expect(surface.ops('push').map(({ x, y, scale }) => [x, y, scale])).toEqual([[100, 100, 14], [300, 100, 14]]);
    expect(rings).toEqual(['#44aaff', '#44aaff']);
    // The shut one is a solid leaf, the open one a frame with its leaf swung out.
    expect(surface.ops('rect')).toHaveLength(1);
    expect(surface.ops('paths')).toHaveLength(2);
  });

  it('keep a size a finger can hit when zoomed out, without covering a house', () => {
    expect(doorBadgeRadius(70, 2)).toBe(14);
    expect(doorBadgeRadius(70, 0.25) * 0.25).toBe(10);
    expect(doorBadgeRadius(70, 0.05)).toBe(52.5);
  });

  it('off the screen are not drawn, nor any in a scene without doors', () => {
    expect(draw({ visible: { x: 250, y: 0, width: 200, height: 200 } }).surface.ops('push').map(({ x }) => x)).toEqual([300]);
    const surface = new RecordingSurface();
    createDoorsLayer({ refused: () => null, now: () => 0 }).draw(surface, frame(playerScene()));
    expect(surface.calls).toEqual([]);
  });

  it('a door turned down shakes and turns red for a moment, and only turns red where less motion is asked for', () => {
    const at = 1000;
    const shaking = draw({ refused: { id: 'shut', at }, now: at + 40 });
    expect(shaking.rings).toEqual(['#ff5d5d', '#44aaff']);
    expect(shaking.surface.ops('push')[0]!.x).not.toBe(100);
    expect(shaking.surface.ops('push')[1]!.x).toBe(300);
    expect(shaking.layer.animating()).toBe(true);
    const still = draw({ refused: { id: 'shut', at }, now: at + 40, still: true });
    expect([still.rings[0], still.surface.ops('push')[0]!.x]).toEqual(['#ff5d5d', 100]);
    const over = draw({ refused: { id: 'shut', at }, now: at + DOOR_REFUSED_MS });
    expect([over.rings[0], over.surface.ops('push')[0]!.x, over.layer.animating()]).toEqual(['#44aaff', 100, false]);
  });

  it('are hit by a mouse on the badge, by a finger near it, and the nearest one wins', () => {
    expect(doorAt(scene, { x: 110, y: 100 }, 1, false)?.id).toBe('shut');
    expect(doorAt(scene, { x: 118, y: 100 }, 1, false)).toBeNull();
    expect(doorAt(scene, { x: 118, y: 100 }, 1, true)?.id).toBe('shut');
    expect(doorAt(scene, { x: 210, y: 100 }, 0.1, true)?.id).toBe('open');
    expect(doorAt(playerScene(), { x: 100, y: 100 }, 1, true)).toBeNull();
  });
});
