/**
 * The light the view's own picture is drawn with, for a page that draws its light itself (`playerVisibility`, `withLight`): the ambient
 * light, and the lamps whose light falls on floor players are shown. Read from the scene Atlas's lighting engine draws
 * (`renderer.view.engine.scene`), private and duck-typed like everything the reader reaches for. Nothing players are shown hangs on it,
 * only how it looks: what cannot be read is left out, and a page draws the map as without it.
 */
import { insideSpans, type DarknessRaster } from './darknessRaster';
import { showsMap, type Point, type Polygon, type Sight } from './visionRules';

export interface LampAnswer {
  /** Atlas's name for the light: `light:` or `token:` and the id of what gives it. Not for players as it is. */
  readonly key: string;
  readonly x: number;
  readonly y: number;
  /** World pixels. */
  readonly bright: number;
  readonly dim: number;
  /** Linear light per channel, 0 to 1, Atlas's colour already mixed towards white. */
  readonly tint: readonly [number, number, number];
  readonly intensity: number;
  readonly animation: string;
  /** Where its light goes, past the walls that stop it. */
  readonly reach: Polygon;
  /** The outline a square's or a line's light shines from; absent for a light from a point. */
  readonly surface?: Polygon;
  /** Places its light falls on that players are shown, flat x, y; at least one. */
  readonly on: readonly number[];
}

export interface LightAnswer {
  /** The light everywhere, 0 to 1, and its colour, `#rrggbb` (null: white). */
  readonly ambient: number;
  readonly color: string | null;
  /** Areas with an ambient light of their own, later ones over earlier; one without a colour has the scene's. */
  /** Each with the shown cells inside it (`on`, flat x, y), a few of a large one's. */
  readonly zones: ReadonlyArray<{ readonly ambient: number; readonly color: string | null; readonly polygon: Polygon; readonly on: readonly number[] }>;
  /** Players are shown floor without light too, by a sense that sees in the dark. */
  readonly beyond: boolean;
  /** Where they are shown floor only because the party remembers it, cell by cell (1), as the darkness is told; no light is seen there. Null where the party keeps no memory. */
  readonly past: { readonly cellSize: number; readonly cols: number; readonly rows: number; readonly cells: Uint8Array } | null;
  readonly lamps: readonly LampAnswer[];
}

/** A lamp's floor is looked over at no more than this many places a side. */
const LOOKS = 32;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isPolygon = (value: unknown): value is Polygon => Array.isArray(value) && value.length >= 3
  && value.every((point: unknown) => isObject(point) && isNumber(point.x) && isNumber(point.y));

/** The light of `scene` (the engine's) as players see it on `grid`; null where it cannot be read. */
export function lightAnswer(scene: unknown, sight: Sight, grid: DarknessRaster): LightAnswer | null {
  if (!isObject(scene) || !Array.isArray(scene.lights) || !isNumber(scene.ambient)) return null;
  const lamps: LampAnswer[] = [];
  for (const light of scene.lights as unknown[]) {
    const lamp = readLamp(light);
    if (!lamp) continue;
    const on = shownFloor(lamp, grid);
    if (on.length > 0) lamps.push(Object.freeze({ ...lamp, on }));
  }
  const zones: Array<LightAnswer['zones'][number]> = [];
  for (const zone of Array.isArray(scene.zones) ? scene.zones as unknown[] : []) {
    if (!isObject(zone) || !isNumber(zone.ambient) || !isPolygon(zone.polygon)) continue;
    // Its floor, whatever lights it: an area nobody sees any of is not told.
    const on = shownFloor({ x: 0, y: 0, dim: Infinity, reach: zone.polygon }, grid);
    if (on.length > 0) zones.push({ ambient: zone.ambient, color: colorOf(zone.ambientColor), polygon: zone.polygon, on });
  }
  return Object.freeze({
    ambient: scene.ambient, color: colorOf(scene.ambientColor), zones,
    beyond: sight.regions.some(({ sense }) => showsMap(sense) && sense.precise && sense.sees.dark !== 'none'),
    past: grid.past ? Object.freeze({ cellSize: grid.cellSize, cols: grid.cols, rows: grid.rows, cells: grid.past }) : null,
    lamps,
  });
}

const colorOf = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** One of the engine's lights; null for a magical darkness (what it swallows is not shown at all) and for anything that is no light. */
function readLamp(light: unknown): Omit<LampAnswer, 'on'> | null {
  if (!isObject(light) || light.darkness === true) return null;
  const { key, x, y, bright, dim, color, intensity, animation, area, surface } = light;
  if (typeof key !== 'string' || !isNumber(x) || !isNumber(y) || !isNumber(bright) || !isNumber(dim) || !(dim > 0) || !isNumber(intensity)) return null;
  if (!Array.isArray(color) || color.length !== 3 || !color.every(isNumber) || !isPolygon(area)) return null;
  const [r, g, b] = color as [number, number, number];
  return {
    key, x, y, bright, dim, tint: [r, g, b], intensity, animation: typeof animation === 'string' ? animation : 'none', reach: area,
    ...(isPolygon(surface) ? { surface } : {}),
  };
}

/** The cells the lamp's light falls on where players see it now, not where they only remember the floor; a few of a large one's: every row of them from its first cell in the light. */
function shownFloor({ x, y, dim, reach, surface }: Pick<LampAnswer, 'x' | 'y' | 'dim' | 'reach' | 'surface'>, { cols, rows, cellSize, dark, past }: DarknessRaster): number[] {
  const on: number[] = [];
  let top = Infinity;
  let bottom = -Infinity;
  for (const point of reach as readonly Point[]) {
    top = Math.min(top, point.y);
    bottom = Math.max(bottom, point.y);
  }
  const stride = Math.max(1, Math.ceil((bottom - top) / cellSize / LOOKS));
  const lastRow = Math.min(rows - 1, Math.floor(bottom / cellSize));
  for (let row = Math.max(0, Math.floor(top / cellSize)); row <= lastRow; row += stride) {
    const cy = (row + 0.5) * cellSize;
    for (const [from, to] of insideSpans(reach, cy)) {
      const last = Math.min(cols - 1, Math.floor(to / cellSize - 0.5));
      for (let col = Math.max(0, Math.ceil(from / cellSize - 0.5)); col <= last; col += stride) {
        const cx = (col + 0.5) * cellSize;
        if (dark[row * cols + col] === 0 && !past?.[row * cols + col] && (surface !== undefined || Math.hypot(cx - x, cy - y) <= dim)) on.push(cx, cy);
      }
    }
  }
  return on;
}
