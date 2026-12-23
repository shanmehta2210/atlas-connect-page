/**
 * Doors players open and close: why one stayed as it was, and how near a token has to stand. Shared with the web page.
 */
import type { ScenePoint } from '../scene/sceneTypes';

/** The door is locked; none of the player's tokens stands by it; the GM's Atlas holds another map just now. */
export const DOOR_REFUSALS = ['locked', 'far', 'not-held'] as const;
export type DoorRefusal = typeof DOOR_REFUSALS[number];

/** The GM turned down a player's request; without a reason there is nothing the player could do about it. */
export interface DoorRefused {
  sceneId: string;
  doorId: string;
  reason?: DoorRefusal;
}

/** Requests a player may make each second. */
export const DOORS_PER_SECOND = 5;
/** How far from the door a token's edge may be, in grid cells: the rule by which Atlas lets a player ask for a door. */
export const DOOR_REACH_CELLS = 1.5;

/** How far `point` lies from the line between `a` and `b`. */
export function distanceToLine(point: ScenePoint, a: ScenePoint, b: ScenePoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length));
  return Math.hypot(point.x - (a.x + along * dx), point.y - (a.y + along * dy));
}
