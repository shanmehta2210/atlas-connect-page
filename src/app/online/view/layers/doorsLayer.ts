/**
 * The doors players see (`PlayerScene.doors`), marked as Atlas marks them in its own player window: a dark disc in a blue
 * ring with a closed or an open door in it, at the middle of the door and over the fog. One the GM turned down shakes and
 * turns red. A badge is a fifth of a cell as in Atlas, but never a speck on a phone. Shared with the web page.
 */
import type { PlayerDoor, PlayerScene, ScenePoint } from '../../scene/sceneTypes';
import type { ViewSurface } from '../ViewSurface';
import type { OverlayLayer } from './layerTypes';

const BADGE_CELLS = 0.2;
/** Smaller than this on screen a badge grows, in CSS pixels (its radius)... */
const BADGE_MIN_PX = 10;
/** ...but not beyond this part of a cell: far out, the doors of a house would lie over each other. */
const BADGE_MAX_CELLS = 0.75;
/** How far from a badge's middle a finger still hits it, in CSS pixels: Atlas's own reach for touch. */
const TOUCH_PX = 22;
const DISC = '#1b1b1f';
const RING = '#44aaff';
const REFUSED = '#ff5d5d';
/** A refused door swings twice in this time (Atlas's own numbers). */
export const DOOR_REFUSED_MS = 300;
const SWINGS = 2;
const SWING = 0.35;

export interface DoorsLayerOptions {
  /** The door the GM turned down just now and when, by `now`; null for none. */
  refused(): { id: string; at: number } | null;
  now(): number;
  /** Whether the player wants less motion: a refused door then only turns red. */
  still?(): boolean;
}

/** A badge's radius in world units at `zoom` screen pixels per world unit. */
export function doorBadgeRadius(cellSize: number, zoom: number): number {
  return Math.max(cellSize * BADGE_CELLS, Math.min(BADGE_MIN_PX / (zoom > 0 ? zoom : 1), cellSize * BADGE_MAX_CELLS));
}

export function createDoorsLayer(options: DoorsLayerOptions): OverlayLayer {
  /** How far the refusal of the door shown red has got, 0 to 1; null when none is on. */
  const refusal = (): { id: string; progress: number } | null => {
    const refused = options.refused();
    const progress = refused ? (options.now() - refused.at) / DOOR_REFUSED_MS : 1;
    return refused && progress < 1 ? { id: refused.id, progress: Math.max(0, progress) } : null;
  };
  return {
    draw(surface, frame): void {
      const doors = frame.scene.doors ?? [];
      if (doors.length === 0) return;
      const radius = doorBadgeRadius(frame.scene.map.cellSize, frame.zoom);
      const { visible } = frame;
      const red = refusal();
      for (const door of doors) {
        if (door.x + radius < visible.x || door.x - radius > visible.x + visible.width || door.y + radius < visible.y || door.y - radius > visible.y + visible.height) continue;
        const swing = red?.id === door.id && !options.still?.() ? Math.sin(red.progress * Math.PI * 2 * SWINGS) * (1 - red.progress) * SWING : 0;
        surface.push(door.x + swing * radius, door.y, 0, radius);
        drawBadge(surface, door.open, red?.id === door.id ? REFUSED : RING);
        surface.pop();
      }
    },
    animating: () => refusal() !== null,
  };
}

/** The badge in a frame where its radius is 1. */
function drawBadge(surface: ViewSurface, open: boolean, color: string): void {
  surface.circle(0, 0, 1, { fill: DISC, alpha: 0.85 });
  surface.circle(0, 0, 1, { stroke: color, lineWidth: 0.14 });
  if (open) {
    // The frame stands empty, and the leaf swings out of it towards the viewer.
    surface.paths([[{ x: -0.34, y: 0.46 }, { x: -0.34, y: -0.56 }, { x: 0.34, y: -0.56 }, { x: 0.34, y: 0.46 }]], false, { stroke: color, lineWidth: 0.1 });
    surface.paths([[{ x: -0.34, y: -0.56 }, { x: 0.1, y: -0.36 }, { x: 0.1, y: 0.7 }, { x: -0.34, y: 0.46 }]], true, { fill: color });
    surface.circle(-0.02, 0.14, 0.06, { fill: DISC });
    return;
  }
  surface.rect(-0.36, -0.58, 0.72, 1.06, { fill: color });
  surface.circle(0.18, -0.02, 0.075, { fill: DISC });
}

/** The door whose badge a world point hits, the nearest of several; null for none. A finger reaches further than a mouse. */
export function doorAt(scene: PlayerScene, point: ScenePoint, zoom: number, touch: boolean): PlayerDoor | null {
  const radius = doorBadgeRadius(scene.map.cellSize, zoom);
  const reach = touch ? Math.max(radius, TOUCH_PX / (zoom > 0 ? zoom : 1)) : radius;
  let best: { door: PlayerDoor; distance: number } | null = null;
  for (const door of scene.doors ?? []) {
    const distance = Math.hypot(point.x - door.x, point.y - door.y);
    if (distance <= reach && (!best || distance < best.distance)) best = { door, distance };
  }
  return best?.door ?? null;
}
