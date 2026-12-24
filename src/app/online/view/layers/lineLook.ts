/**
 * A drawing's line as Atlas 0.19 and later draws it: whole, in dashes or in dots, and cut short for the arrowheads at its
 * ends. Dashes are three line widths long and as far apart, dots two widths apart, both stretched a little so the line
 * ends with one; an arrowhead is four widths long, at most half the line, and three and a half wide. Pure.
 */
import type { PlayerDrawing, ScenePoint } from '../../scene/sceneTypes';

const DASH = 3;
const DOT_STEP = 2;
const HEAD_LENGTH = 4;
const HEAD_WIDTH = 3.5;
/** More pieces than this are only a whole line again. */
const MOST_PIECES = 10_000;

export interface LineLook {
  /** What to stroke; a piece of one point is a dot. */
  pieces: ScenePoint[][];
  /** The arrowheads, each a triangle to fill. */
  heads: ScenePoint[][];
}

const lengthOf = (points: readonly ScenePoint[]): number => {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  return sum;
};

/** The part of a line between two distances along it, its corners kept. */
function stretch(points: readonly ScenePoint[], from: number, to: number): ScenePoint[] {
  const part: ScenePoint[] = [];
  let before = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const at = (distance: number): ScenePoint => {
      const share = length > 0 ? Math.max(0, Math.min(1, (distance - before) / length)) : 0;
      return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
    };
    const end = before + length;
    if (part.length === 0 && (from <= end || i === points.length - 1)) part.push(at(from));
    if (part.length > 0) {
      if (to <= end || i === points.length - 1) { part.push(at(to)); return part; }
      if (end > from) part.push({ x: b.x, y: b.y });
    }
    before = end;
  }
  return part;
}

function headOf(points: readonly ScenePoint[], length: number): ScenePoint[] | null {
  const [tip, base] = [points[0]!, stretch(points, 0, length).at(-1)!];
  const away = Math.hypot(base.x - tip.x, base.y - tip.y);
  if (!(away > 0)) return null;
  const [dx, dy] = [(base.x - tip.x) / away, (base.y - tip.y) / away];
  const half = ((HEAD_WIDTH / HEAD_LENGTH) * length) / 2;
  const [x, y] = [tip.x + dx * length, tip.y + dy * length];
  return [{ x: tip.x, y: tip.y }, { x: x - dy * half, y: y + dx * half }, { x: x + dy * half, y: y - dx * half }];
}

function broken(points: readonly ScenePoint[], width: number, dash: 'dashed' | 'dotted'): ScenePoint[][] {
  const length = lengthOf(points);
  if (!(length > 0)) return [[{ ...points[0]! }]];
  const [first, last] = [points[0]!, points[points.length - 1]!];
  const closed = points.length >= 4 && first.x === last.x && first.y === last.y;
  if (dash === 'dotted') {
    const steps = Math.round(length / (DOT_STEP * width));
    const dots = Math.min(MOST_PIECES, closed ? Math.max(1, steps) : Math.max(2, steps + 1));
    const step = length / (closed ? dots : dots - 1);
    return Array.from({ length: dots }, (_, index) => [stretch(points, index * step, index * step)[0]!]);
  }
  const [on, off] = [DASH * width, DASH * width];
  const count = Math.min(MOST_PIECES, Math.max(1, Math.round((closed ? length : length + off) / (on + off))));
  const fit = length / (closed ? count * (on + off) : count * on + (count - 1) * off);
  return Array.from({ length: count }, (_, index) => {
    const from = index * (on + off) * fit;
    return stretch(points, from, Math.min(length, from + on * fit));
  });
}

export function lineLook(drawing: Pick<PlayerDrawing, 'points' | 'width' | 'dash' | 'ends'>): LineLook {
  const { points, width, dash, ends } = drawing;
  if (points.length < 2 || !(width > 0) || (!dash && !ends)) return { pieces: [points], heads: [] };
  const heads: ScenePoint[][] = [];
  let line: readonly ScenePoint[] = points;
  const length = lengthOf(points);
  const head = ends ? Math.min(HEAD_LENGTH * width, length / 2) : 0;
  if (head > 0) {
    for (const from of ends === 'both' ? [[...points].reverse(), points] : [[...points].reverse()]) { const triangle = headOf(from, head); if (triangle) heads.push(triangle); }
    line = stretch(points, ends === 'both' ? head : 0, length - head);
  }
  return { pieces: dash ? broken(line, width, dash) : [[...line]], heads };
}
