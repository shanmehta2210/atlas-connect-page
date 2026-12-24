/**
 * The darkness of a lit scene as players receive it: one fog paint lasso over every dark
 * cell, so both players' clients draw it as they draw the GM's fog, opaque and above
 * everything. Its outline follows the cell edges, but runs straight where they only step along a
 * slanted wall or the round end of a light (`smoothed`), every loop of it oriented alike (dark on
 * the same side), and the loops are joined into one ring by zero-width bridges, each walked
 * there and back: under nonzero (and even-odd) filling only the dark area is filled.
 */
import type { WorldBounds } from './FogCoverage';
import type { DarknessGrid } from './lightingFrame';
import { SCENE_LIMITS } from './sceneLimits';
import type { PlayerFogOp, ScenePoint } from './sceneTypes';
import { simplifyPoints } from './simplifyPoints';

/** The darkness's fog id; GM fog ids are random, never this. */
export const DARKNESS_FOG_ID = 'atlas-lighting-darkness';
/** After every GM fog operation (their order is a timestamp), so nothing the GM erased reveals it again. */
export const DARKNESS_ORDER = Number.MAX_SAFE_INTEGER;
/** How far, in cells, a straightened edge may leave the middles of the steps it runs through. */
export const SMOOTH_TOLERANCE = 0.35;

export interface Darkness {
  /** The darkness's fog operation, by id; empty when nothing is dark. */
  fog: Readonly<Record<string, PlayerFogOp>>;
  /**
   * The dark area as rectangles, clipped to the map: a description only. Nothing is checked against it; texts and
   * drawings are checked cell by cell against the raster (`LightingFrame.shows`, ruling L-POS).
   */
  covered: readonly WorldBounds[];
}

export const NO_DARKNESS: Darkness = { fog: {}, covered: [] };

export function darknessOf(raster: DarknessGrid): Darkness {
  let grid = raster;
  for (;;) {
    if (!grid.dark.includes(1)) return NO_DARKNESS;
    const points = outline(grid);
    // A finer outline than a fog operation may carry is drawn coarser, never left out.
    if (points.length > SCENE_LIMITS.points) {
      grid = coarser(grid);
      continue;
    }
    const op: PlayerFogOp = { type: 'lasso', erase: false, order: DARKNESS_ORDER, points };
    return { fog: { [DARKNESS_FOG_ID]: op }, covered: rectangles(grid) };
  }
}

/** The outline of the marked cells of `raster` as one ring of at most `most` corners (drawn coarser until it is), filled as the darkness is; empty for none. */
export function outlineWithin(raster: DarknessGrid, most: number): ScenePoint[] {
  for (let grid = raster; ; grid = coarser(grid)) {
    const points = outline(grid);
    if (points.length <= most) return points;
  }
}

/** Half as many cells each way; a cell is dark when any of the cells it holds is. */
function coarser(grid: DarknessGrid): DarknessGrid {
  const cols = Math.ceil(grid.cols / 2);
  const rows = Math.ceil(grid.rows / 2);
  const dark = new Uint8Array(cols * rows);
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      if (grid.dark[row * grid.cols + col]) dark[(row >> 1) * cols + (col >> 1)] = 1;
    }
  }
  return { cols, rows, cellSize: grid.cellSize * 2, map: grid.map, dark };
}

/** The boundary of the dark cells as one ring of world points, clipped to the map. */
function outline(grid: DarknessGrid): ScenePoint[] {
  const [first, ...others] = traceLoops(grid).map(smoothed);
  if (!first) return [];
  const ring = [...first, first[0]!];
  for (const loop of others) ring.push(...loop, loop[0]!, first[0]!);
  const toWorld = ({ x: col, y: row }: ScenePoint): ScenePoint => ({
    x: Math.min(roundToTenth(col * grid.cellSize), grid.map.width),
    y: Math.min(roundToTenth(row * grid.cellSize), grid.map.height),
  });
  return ring.map(toWorld);
}

const roundToTenth = (value: number): number => Math.round(value * 10) / 10;

type Vertex = readonly [col: number, row: number];

/**
 * The loop as the eye reads it. Square cells draw a slanted wall, or the round end of a light, as steps one cell high; the line behind
 * them runs through the middle of every step, so there the outline runs (and over the middle of the run at the top of a round). A wall
 * along the cells and a corner of two walls have no such step and stay exactly where they are.
 */
function smoothed(loop: readonly Vertex[]): ScenePoint[] {
  const count = loop.length;
  const at = (index: number): Vertex => loop[(index + count) % count]!;
  const runs = loop.map((from, index): Vertex => [at(index + 1)[0] - from[0], at(index + 1)[1] - from[1]]);
  const run = (index: number): Vertex => runs[(index + count) % count]!;
  /** Above 0 where the runs on both sides of `index` go the same way, below 0 where the outline turns back. */
  const onwards = (index: number): number => run(index - 1)[0] * run(index + 1)[0] + run(index - 1)[1] * run(index + 1)[1];
  const steps = runs.map(([dx, dy], index) => Math.abs(dx) + Math.abs(dy) === 1 && onwards(index) > 0);
  const step = (index: number): boolean => steps[(index + count) % count]!;
  const points: ScenePoint[] = [];
  /** The places in `points` of the corners that stay. */
  const corners: number[] = [];
  runs.forEach(([dx, dy], index) => {
    const [x, y] = at(index);
    if (!step(index) && !step(index - 1)) corners.push(points.push({ x, y }) - 1);
    if (step(index) || (step(index - 1) && step(index + 1) && onwards(index) < 0)) points.push({ x: x + dx / 2, y: y + dy / 2 });
  });
  if (points.length === corners.length || points.length < 4) return loop.map(([x, y]) => ({ x, y }));
  // A round without a corner is held at two places far apart.
  const held = corners.length > 1 ? corners : [corners[0] ?? 0, farthestFrom(points, corners[0] ?? 0)].sort((a, b) => a - b);
  const line: ScenePoint[] = [];
  held.forEach((from, index) => {
    const to = held[index + 1] ?? held[0]! + points.length;
    const part = Array.from({ length: to - from + 1 }, (_, offset) => points[(from + offset) % points.length]!);
    line.push(...simplifyPoints(part, SMOOTH_TOLERANCE).slice(0, -1));
  });
  return line.length >= 3 ? line : points;
}

function farthestFrom(points: readonly ScenePoint[], from: number): number {
  const start = points[from]!;
  let best = from;
  let bestDistance = -1;
  points.forEach((point, index) => {
    const distance = (point.x - start.x) ** 2 + (point.y - start.y) ** 2;
    if (distance > bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
}

/**
 * Every boundary edge between a dark cell and one that is not (or the map's edge), walked
 * clockwise around the dark cells, chained into closed loops of their corners only.
 */
function traceLoops({ cols, rows, dark }: DarknessGrid): Vertex[][] {
  const width = cols + 1;
  const isDark = (col: number, row: number): boolean => col >= 0 && row >= 0 && col < cols && row < rows && dark[row * cols + col] === 1;
  // Each corner starts at most two edges (where two dark cells touch diagonally).
  const next = new Int32Array(width * (rows + 1) * 2).fill(-1);
  const add = (fromCol: number, fromRow: number, toCol: number, toRow: number): void => {
    const slot = (fromRow * width + fromCol) * 2;
    next[next[slot] === -1 ? slot : slot + 1] = toRow * width + toCol;
  };
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (!isDark(col, row)) continue;
      if (!isDark(col, row - 1)) add(col, row, col + 1, row);
      if (!isDark(col + 1, row)) add(col + 1, row, col + 1, row + 1);
      if (!isDark(col, row + 1)) add(col + 1, row + 1, col, row + 1);
      if (!isDark(col - 1, row)) add(col, row + 1, col, row);
    }
  }
  const take = (vertex: number): number => {
    const slot = vertex * 2;
    const second = next[slot + 1]!;
    if (second !== -1) {
      next[slot + 1] = -1;
      return second;
    }
    const first = next[slot]!;
    next[slot] = -1;
    return first;
  };
  const loops: Vertex[][] = [];
  for (let start = 0; start < width * (rows + 1); start++) {
    while (next[start * 2] !== -1 || next[start * 2 + 1] !== -1) {
      const walk: number[] = [start];
      for (let at = take(start); at !== start; at = take(at)) walk.push(at);
      loops.push(corners(walk.map((vertex): Vertex => [vertex % width, Math.floor(vertex / width)])));
    }
  }
  return loops;
}

/** The loop without the points where it runs straight on. */
function corners(loop: readonly Vertex[]): Vertex[] {
  return loop.filter((point, index) => {
    const before = loop[(index + loop.length - 1) % loop.length]!;
    const after = loop[(index + 1) % loop.length]!;
    return (point[0] - before[0]) * (after[1] - point[1]) !== (point[1] - before[1]) * (after[0] - point[0]);
  });
}

/** The dark cells as rectangles: runs of each row, joined with the same run of the rows below. */
function rectangles({ cols, rows, cellSize, map, dark }: DarknessGrid): WorldBounds[] {
  const done: WorldBounds[] = [];
  let open = new Map<string, WorldBounds>();
  for (let row = 0; row <= rows; row++) {
    const still = new Map<string, WorldBounds>();
    for (let col = 0; row < rows && col < cols; col++) {
      if (!dark[row * cols + col]) continue;
      const from = col;
      while (col + 1 < cols && dark[row * cols + col + 1]) col++;
      const key = `${from}:${col}`;
      const top = row * cellSize;
      const bottom = Math.min((row + 1) * cellSize, map.height);
      const x = from * cellSize;
      const rect = open.get(key) ?? { x, y: top, width: Math.min((col + 1) * cellSize, map.width) - x, height: 0 };
      rect.height = bottom - rect.y;
      still.set(key, rect);
    }
    for (const [key, rect] of open) if (!still.has(key)) done.push(rect);
    open = still;
  }
  return done;
}
