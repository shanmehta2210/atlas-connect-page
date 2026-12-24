import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playerVisibilityApi } from '../../../packages/atlas-host/src/lighting/playerVisibility';
import type { PlayerVisibility } from '../../../packages/atlas-host/src/lighting/types';
import { litView, REAL } from '../../fake/fakeStockLighting';

type Ready = Extract<PlayerVisibility, { status: 'ready' }>;

const square = (x: number, y: number, half: number) => [{ x: x - half, y: y - half }, { x: x + half, y: y - half }, { x: x + half, y: y + half }, { x: x - half, y: y + half }];
/** A lamp as Atlas's lighting engine holds it. */
const lamp = (key: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  key, x, y, bright: 50, dim: 100, color: [1, 0.6, 0.3], intensity: 1, animation: 'torch', area: square(x, y, 100), flame: 12, ...extra,
});
const [torch] = REAL.reaches;
/** Where the real scene's token sees a lit floor: beside a torch in its room. */
const LIT = { x: torch!.origin.x, y: torch!.origin.y };

function withEngine(scene: unknown) {
  const lit = litView();
  lit.controller!.renderer.view = { engine: { scene } };
  return { lit, api: playerVisibilityApi(lit.deps) };
}
const ask = (api: ReturnType<typeof playerVisibilityApi>, options: Record<string, unknown> = { withLight: true }) => api.playerVisibility('view-a', options) as Ready;

describe('the light of a lit scene, on a stock Atlas', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('is told only when asked for, and never for the point of view of one token', () => {
    const { api } = withEngine({ lights: [lamp('light:a', LIT.x, LIT.y)], ambient: 0.1 });
    expect(ask(api, {}).light).toBeUndefined();
    expect(ask(api, { withLight: true, onlyToken: REAL.sight.regions[0]!.tokenId }).light).toBeUndefined();
    expect(ask(api).light).toMatchObject({ ambient: 0.1, color: null, zones: [], beyond: false, lamps: [{ key: 'light:a', x: LIT.x, y: LIT.y, bright: 50, dim: 100, tint: [1, 0.6, 0.3], intensity: 1, animation: 'torch' }] });
  });

  it('has only the lamps whose light falls on floor players are shown, with places of it', () => {
    const { api } = withEngine({
      lights: [lamp('light:near', LIT.x, LIT.y), lamp('light:off-map', -900, -900), lamp('light:walled', LIT.x, LIT.y, { area: square(-500, -500, 20) })], ambient: 0.1,
    });
    const answer = ask(api);
    expect(answer.light!.lamps.map(({ key }) => key)).toEqual(['light:near']);
    const { cellSize, cols, shown } = answer.darkness;
    const { on } = answer.light!.lamps[0]!;
    expect(on.length).toBeGreaterThan(0);
    for (let at = 0; at < on.length; at += 2) {
      expect(shown[Math.floor(on[at + 1]! / cellSize) * cols + Math.floor(on[at]! / cellSize)]).toBe(1);
      expect(Math.hypot(on[at]! - LIT.x, on[at + 1]! - LIT.y)).toBeLessThanOrEqual(100);
    }
  });

  it('leaves out a magical darkness and whatever is no lamp', () => {
    const { api } = withEngine({
      lights: [lamp('light:dark', LIT.x, LIT.y, { darkness: true }), lamp('light:none', LIT.x, LIT.y, { dim: 0 }), lamp('light:colour', LIT.x, LIT.y, { color: 'red' }), lamp('light:far', NaN, 0), null, 7,
        lamp('light:ok', LIT.x, LIT.y, { surface: square(LIT.x, LIT.y, 10) })], ambient: 0.2, ambientColor: '#8899ff',
      zones: [{ ambient: 0.8, ambientColor: '#ffeedd', polygon: square(LIT.x, LIT.y, 40), soft: 4 }, { ambient: 0.5, polygon: square(LIT.x, LIT.y, 20) }, { ambient: 0.9, polygon: square(-9000, -9000, 20) }, { ambient: 'x', polygon: [] }],
    });
    const { light } = ask(api);
    expect(light!.lamps.map(({ key }) => key)).toEqual(['light:ok']);
    expect(light!.lamps[0]!.surface).toHaveLength(4);
    expect(light!.color).toBe('#8899ff');
    expect(light!.zones.map(({ ambient, color }) => [ambient, color])).toEqual([[0.8, '#ffeedd'], [0.5, null]]);
  });

  it('is absent where the engine cannot be read, and the rest of the answer stays as it is', () => {
    const plain = ask(playerVisibilityApi(litView().deps), {});
    for (const scene of [undefined, null, {}, { lights: 'none', ambient: 0.1 }, { lights: [], ambient: 'dim' }]) {
      const answer = ask(withEngine(scene).api);
      expect(answer.light).toBeUndefined();
      expect(answer.darkness).toEqual(plain.darkness);
    }
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = ask(withEngine({ ambient: 0.1, get lights(): never { throw new Error('changed'); } }).api);
    expect(broken.status).toBe('ready');
    expect(broken.light).toBeUndefined();
    error.mockRestore();
  });

  it('is the same object until a lamp, the ambient light or the sight changes', () => {
    const scene = { lights: [lamp('light:a', LIT.x, LIT.y)], ambient: 0.1 };
    const { api } = withEngine(scene);
    const first = ask(api).light;
    expect(ask(api).light).toBe(first);
    scene.lights = [lamp('light:a', LIT.x + 5, LIT.y)];
    const moved = ask(api).light;
    expect(moved).not.toBe(first);
    expect(moved!.lamps[0]!.x).toBe(LIT.x + 5);
    scene.ambient = 0.4;
    expect(ask(api).light!.ambient).toBe(0.4);
  });
});
