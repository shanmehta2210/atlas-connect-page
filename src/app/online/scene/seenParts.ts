/**
 * Whether players see some part of a text or a line that also reaches where they do not see: Atlas's own player window
 * then shows that part and darkens the rest, and so does a player's page, once it is sent. Judged by places on the thing
 * itself (its letters, its line), not by the box around it, so nothing is sent for what only comes near. Pure.
 */
import type { TextElement } from '@atlas-vtt/api-types';
import { finiteOr, positiveOr, positiveOrNull, textOr } from './coerce';
import type { Shows } from './FogCoverage';
import { DEFAULT_FONT_SIZE, TEXT_LINE_HEIGHT } from './objectBounds';
import type { ScenePoint } from './sceneTypes';

/** How far apart a line's places are judged, in map pixels, and how many of one line at most. */
const STEP = 24;
const MOST_PLACES = 2000;
/** A narrow letter's width in font sizes: a text is judged by no more room than its letters surely fill. */
const NARROW_CHAR_WIDTH = 0.4;

const seen = (visible: Shows, x: number, y: number): boolean => visible.shows({ x, y, width: 0, height: 0 });

export function lineIsSeen(points: readonly ScenePoint[], visible: Shows): boolean {
  let places = 0;
  for (let i = 0; i < points.length; i++) {
    const [a, b] = [points[Math.max(0, i - 1)]!, points[i]!];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / STEP));
    for (let step = 1; step <= steps; step++) {
      if (seen(visible, a.x + ((b.x - a.x) * step) / steps, a.y + ((b.y - a.y) * step) / steps)) return true;
      if (++places >= MOST_PLACES) return false;
    }
  }
  return false;
}

export function textIsSeen(text: TextElement, visible: Shows): boolean {
  const size = positiveOr(text.fontSize, DEFAULT_FONT_SIZE) * positiveOr(text.scale, 1);
  const wrap = positiveOrNull(text.width);
  const letters = textOr(text.text, '').split('\n').reduce((most, line) => Math.max(most, line.trim().length), 0);
  if (letters === 0) return false;
  const full = letters * size * NARROW_CHAR_WIDTH;
  const width = wrap === null ? full : Math.min(full, wrap * positiveOr(text.scale, 1));
  const lines = textOr(text.text, '').split('\n').length * (wrap === null ? 1 : Math.max(1, Math.round(full / Math.max(width, 1))));
  const angle = (finiteOr(text.rotation, 0) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const across = Math.min(64, Math.max(1, Math.round(width / (size / 2))));
  for (let line = 0; line < Math.min(64, lines); line++) {
    const dy = (line - (lines - 1) / 2) * size * TEXT_LINE_HEIGHT;
    for (let i = 0; i <= across; i++) {
      const dx = (i / across - 0.5) * width;
      if (seen(visible, finiteOr(text.x, 0) + dx * cos - dy * sin, finiteOr(text.y, 0) + dx * sin + dy * cos)) return true;
    }
  }
  return false;
}
