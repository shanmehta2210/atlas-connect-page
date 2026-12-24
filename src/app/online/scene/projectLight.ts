/**
 * The light of a lit scene as players' page draws it over the map (`PlayerLight`, `PlayerLamp`): what Atlas's reader answers with (`withLight`), read
 * closed and cut to the limits. The darkness says what players see; this only how it looks, so what does not read is left out. A lamp is told only while
 * it shines on floor these players are shown: past the lighting's darkness (the reader's own check, `on`) and out of the GM's fog (checked here).
 */
import { outlineWithin } from './darknessFog';
import type { FogCoverage, Shows } from './FogCoverage';
import { SCENE_LIMITS, SCENE_RANGES } from './sceneLimits';
import type { LightColor, PlayerLamp, PlayerLight, ScenePoint } from './sceneTypes';
import { finitePoints, simplifyPoints } from './simplifyPoints';

export interface ProjectedLight {
  light: PlayerLight | null;
  lamps: Record<string, PlayerLamp>;
}

const NO_LIGHT: ProjectedLight = Object.freeze({ light: null, lamps: {} });
/** An outline is drawn with fewer corners, up to this many world pixels off: the picture of the light is no finer. */
const OUTLINE_TOLERANCE = 1.5;

type Raw = Record<string, unknown>;
const isObj = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const within = ([min, max]: readonly [number, number], value: number): number => Math.min(max, Math.max(min, value));
const round = (value: number, places: number): number => Math.round(value * 10 ** places) / 10 ** places;

/** The last answer worked out, with the fog it was checked against: while both are the same, so is what players are told (and nothing is compared twice). */
const told = new WeakMap<object, { coverage: FogCoverage; light: ProjectedLight }>();

export function lightFor(answer: object, coverage: FogCoverage, fog: Shows): ProjectedLight {
  const known = told.get(answer);
  if (known && known.coverage === coverage) return known.light;
  const light = projectLight(answer, (x, y) => (fog.showsSome ?? fog.shows)({ x, y, width: 0, height: 0 }));
  told.set(answer, { coverage, light });
  return light;
}

/** `answer` for the wire; `uncovered` says whether the GM's fog leaves a point open. */
export function projectLight(answer: unknown, uncovered: (x: number, y: number) => boolean): ProjectedLight {
  if (!isObj(answer) || !finite(answer.ambient) || !Array.isArray(answer.lamps)) return NO_LIGHT;
  const zones: NonNullable<PlayerLight['zones']> = [];
  // Of more zones than players get, the last: they lie over the others.
  for (const zone of Array.isArray(answer.zones) ? (answer.zones as unknown[]).slice(-SCENE_LIMITS.lightZones) : []) {
    if (!isObj(zone) || !finite(zone.ambient) || !Array.isArray(zone.on) || !shinesInTheOpen(zone.on as unknown[], uncovered)) continue;
    const area = outlineOf(zone.polygon);
    if (area) zones.push({ ambient: ambientOf(zone.ambient, zone.color ?? answer.color), area });
  }
  const shining: Array<{ key: string; places: number; raw: Raw }> = [];
  for (const raw of answer.lamps as unknown[]) {
    if (isObj(raw) && typeof raw.key === 'string' && Array.isArray(raw.on) && shinesInTheOpen(raw.on as unknown[], uncovered)) shining.push({ key: raw.key, places: raw.on.length, raw });
  }
  // Of more than players get, those that light most of what they see.
  shining.sort((a, b) => b.places - a.places || (a.key < b.key ? -1 : 1));
  const lamps: Record<string, PlayerLamp> = {};
  let count = 0;
  for (const { key, raw } of shining) {
    const lamp = count < SCENE_LIMITS.lamps ? lampOf(raw) : null;
    if (!lamp) continue;
    lamps[lampId(key)] = lamp;
    count++;
  }
  const past = pastOf(answer.past);
  return {
    light: {
      ambient: ambientOf(answer.ambient, answer.color),
      ...(zones.length > 0 ? { zones } : {}),
      ...(answer.beyond === true ? { beyond: true as const } : {}),
      ...(past ? { past } : {}),
    },
    lamps,
  };
}

/** The cells players only remember as the outline they are drawn by, empty for none; null where the party keeps no memory, and for cells that do not hold together. */
function pastOf(value: unknown): number[] | null {
  if (!isObj(value)) return null;
  const { cellSize, cols, rows, cells } = value;
  if (!finite(cellSize) || !(cellSize > 0) || !Number.isInteger(cols) || !Number.isInteger(rows) || !(cells instanceof Uint8Array) || cells.length !== (cols as number) * (rows as number)) return null;
  const grid = { cellSize, cols: cols as number, rows: rows as number, dark: cells, map: { width: (cols as number) * cellSize, height: (rows as number) * cellSize } };
  const ring = outlineWithin(grid, SCENE_LIMITS.pastCorners);
  return ring.flatMap(({ x, y }) => [Math.round(within(SCENE_RANGES.coordinate, x)), Math.round(within(SCENE_RANGES.coordinate, y))]);
}

/** The places a lamp's light falls on are flat x, y; one of them out of the fog is enough. */
function shinesInTheOpen(on: readonly unknown[], uncovered: (x: number, y: number) => boolean): boolean {
  for (let at = 0; at + 1 < on.length; at += 2) {
    const x = on[at];
    const y = on[at + 1];
    if (finite(x) && finite(y) && uncovered(x, y)) return true;
  }
  return false;
}

function lampOf({ x, y, bright, dim, tint, intensity, reach, surface }: Raw): PlayerLamp | null {
  if (!finite(x) || !finite(y) || !finite(bright) || !finite(dim) || !finite(intensity) || !Array.isArray(tint) || tint.length !== 3 || !tint.every(finite)) return null;
  const outline = outlineOf(reach);
  const far = round(within(SCENE_RANGES.mapSize, dim), 1);
  if (!outline || !(far > 0)) return null;
  const color = tint.map((channel: number) => round(within(SCENE_RANGES.lampColor, channel * intensity), 3)) as LightColor;
  const own = finitePoints(surface);
  const breadth = own.length > 0 ? own.reduce((sum, point) => sum + Math.hypot(point.x - x, point.y - y), 0) / own.length : 0;
  return {
    x: round(within(SCENE_RANGES.coordinate, x), 1), y: round(within(SCENE_RANGES.coordinate, y), 1),
    bright: round(within(SCENE_RANGES.mapSize, bright), 1), dim: far,
    ...(breadth > 0 ? { breadth: round(within(SCENE_RANGES.mapSize, breadth), 1) } : {}),
    color, reach: outline,
  };
}

/** A closed outline with no more corners than it needs, flat, on whole pixels; null for none. */
function outlineOf(value: unknown): number[] | null {
  const points = finitePoints(value);
  const [first] = points;
  if (!first) return null;
  let tolerance = OUTLINE_TOLERANCE;
  let corners: ScenePoint[] = [];
  do {
    corners = simplifyPoints([...points, first], tolerance).slice(0, -1);
    tolerance *= 2;
  } while (corners.length > SCENE_LIMITS.lampCorners);
  if (corners.length < 3) return null;
  return corners.flatMap((point) => [Math.round(within(SCENE_RANGES.coordinate, point.x)), Math.round(within(SCENE_RANGES.coordinate, point.y))]);
}

/** An ambient light of a strength and a colour (`#rrggbb`; anything else is white) as linear light. */
function ambientOf(strength: number, color: unknown): LightColor {
  const value = typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? Number.parseInt(color.slice(1), 16) : 0xffffff;
  const channel = (shift: number): number => {
    const srgb = ((value >> shift) & 0xff) / 255;
    const linear = srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    return round(within([0, 1], strength) * linear, 3);
  };
  return [channel(16), channel(8), channel(0)];
}

/** Another start for the lamps' ids each time Obsidian runs: nobody finds the GM's own id by trying some. */
const LAMP_SEED = crypto.getRandomValues(new Uint32Array(1))[0]! | 0;

/** An id that stays the lamp's own and says nothing of the GM's (a hidden token may carry it). */
function lampId(key: string): string {
  let hash = 2166136261 ^ LAMP_SEED;
  for (let at = 0; at < key.length; at++) hash = Math.imul(hash ^ key.charCodeAt(at), 16777619);
  return `lamp-${(hash >>> 0).toString(36)}`;
}
