/**
 * The doors players see, by the rules of Atlas's own player window: only ordinary doors (a secret one stays the GM's,
 * open or closed), only where players see the map right beside the door, and never that one is locked.
 */
import { finiteOrNull } from './coerce';
import type { Shows } from './FogCoverage';
import { SCENE_LIMITS, SCENE_RANGES } from './sceneLimits';
import type { PlayerDoor, ScenePoint } from './sceneTypes';
import { isSceneId } from './sceneValidation';

/** A door of the GM's walls, as far as opening it goes. */
export interface DoorWall {
  p1: ScenePoint;
  p2: ScenePoint;
  open: boolean;
  locked: boolean;
}

type Rec = Record<string, unknown>;
const isRec = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);

function pointOf(value: unknown): ScenePoint | null {
  if (!isRec(value)) return null;
  const x = finiteOrNull(value.x);
  const y = finiteOrNull(value.y);
  return x === null || y === null ? null : { x, y };
}

/** Whether the scene's objects carry walls at all (a stock Atlas's do): without them players are told of no doors. */
export function hasWalls(objects: unknown): boolean {
  return isRec(objects) && isRec(objects.walls);
}

/** The ordinary door `id` among a scene's walls, or null: a wall, a secret door, or none by that id. */
export function doorWall(objects: unknown, id: string): DoorWall | null {
  const walls = isRec(objects) ? objects.walls : undefined;
  const wall = isRec(walls) && Object.hasOwn(walls, id) ? walls[id] : undefined;
  if (!isRec(wall) || wall.type !== 'door') return null;
  const p1 = pointOf(wall.p1);
  const p2 = pointOf(wall.p2);
  // Atlas's door is closed until something says it is open.
  return p1 && p2 ? { p1, p2, open: wall.closed === false, locked: wall.locked === true } : null;
}

/**
 * How far from the door's line its sides are looked at, in grid cells. Atlas looks 4 pixels off either side; the darkness
 * players are sent is made of cells of 8 pixels or more, and the one the line runs through is dark, so the next ones
 * are looked at too.
 */
const SIDES = [0.05, 0.12, 0.2] as const;

function besides({ p1, p2 }: Pick<DoorWall, 'p1' | 'p2'>, cellSize: number): ScenePoint[] {
  const middle = middleOf(p1, p2);
  const length = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (!(length > 0)) return [middle];
  const across = { x: -(p2.y - p1.y) / length, y: (p2.x - p1.x) / length };
  return SIDES.flatMap((share) => [1, -1].map((side) => ({
    x: middle.x + across.x * share * cellSize * side, y: middle.y + across.y * share * cellSize * side,
  })));
}

const middleOf = (a: ScenePoint, b: ScenePoint): ScenePoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const inRange = (value: number, [min, max]: readonly [number, number]): boolean => value >= min && value <= max;

export function projectDoors(objects: unknown, visible: Shows, cellSize: number): PlayerDoor[] {
  const walls = isRec(objects) ? objects.walls : undefined;
  if (!isRec(walls)) return [];
  const doors: PlayerDoor[] = [];
  for (const id of Object.keys(walls).sort()) {
    if (doors.length >= SCENE_LIMITS.doors) break;
    const wall = doorWall(objects, id);
    if (!wall || !isSceneId(id)) continue;
    const { x, y } = middleOf(wall.p1, wall.p2);
    if (!inRange(x, SCENE_RANGES.coordinate) || !inRange(y, SCENE_RANGES.coordinate)) continue;
    if (besides(wall, cellSize).some((point) => visible.shows({ ...point, width: 0, height: 0 }))) doors.push({ id, x, y, open: wall.open });
  }
  return doors;
}
