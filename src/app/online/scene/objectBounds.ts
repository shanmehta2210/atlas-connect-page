/** World-space bounds of scene objects, to test them against the fog coverage. */
import { tokenDiameterInCells } from '@atlas-vtt/shared/draw';
import type { TextElement } from '@atlas-vtt/api-types';
import { finiteOr, positiveOr, positiveOrNull, textOr, textOrNull } from './coerce';
import type { WorldBounds } from './FogCoverage';
import type { PlayerDrawing } from './sceneTypes';

export const DEFAULT_GRID_SIZE = 70;
export const DEFAULT_FONT_SIZE = 16;
/** Widest glyph width and line height in font sizes: the GM side over-estimates text boxes (never smaller than drawn), it does not measure them. */
export const TEXT_CHAR_WIDTH = 1;
export const TEXT_LINE_HEIGHT = 1.25;

/** A token's footprint: its cells (at least one) times the grid size, centred on the token. */
export function tokenBounds(token: { x: number; y: number; size: number }, gridSize: number): WorldBounds {
  const side = Math.max(1, tokenDiameterInCells(token.size)) * gridSize;
  return { x: token.x - side / 2, y: token.y - side / 2, width: side, height: side };
}

/**
 * A text's estimated box, centred on its position like `TextRenderer` draws it.
 * A rotated text gets a square of the box's diagonal, which holds it at any angle. A text with a width of its own is
 * wrapped to it (Atlas 0.19): as many lines as Atlas broke it into, or one more than its letters would fill.
 */
export function textBounds(text: TextElement): WorldBounds {
  const fontSize = positiveOr(text.fontSize, DEFAULT_FONT_SIZE);
  // `TextRenderer` draws a background with `padding || 8`, and none without one.
  const hasBackground = textOrNull(text.backgroundColor) !== null;
  const padding = hasBackground ? Math.max(0, finiteOr(text.padding, 0)) || 8 : Math.max(0, finiteOr(text.padding, 0));
  const scale = positiveOr(text.scale, 1);
  const lines = textOr(text.text, '').split('\n');
  const glyph = fontSize * TEXT_CHAR_WIDTH;
  const longest = lines.reduce((max, line) => Math.max(max, line.length), 1) * glyph;
  const wrap = positiveOrNull(text.width);
  const { breaks } = text as { breaks?: unknown };
  const wrapped = wrap === null || longest <= wrap ? lines.length
    : Array.isArray(breaks) && breaks.length > 0 ? lines.length + breaks.length
      : lines.reduce((count, line) => count + (line.length * glyph <= wrap ? 1 : Math.ceil((line.length * glyph) / Math.max(wrap, glyph)) + 1), 0);
  // The widest word may stand out of a narrow width.
  const word = wrap === null ? 0 : lines.reduce((max, line) => Math.max(max, ...line.split(/\s/).map((each) => each.length)), 1) * glyph;
  const width = ((wrap === null ? longest : Math.max(wrap, Math.min(longest, word))) + 2 * padding) * scale;
  const height = (Math.max(positiveOrNull(text.height) ?? 0, wrapped * fontSize * TEXT_LINE_HEIGHT) + 2 * padding) * scale;
  const rotated = finiteOr(text.rotation, 0) % 360 !== 0;
  const boxWidth = rotated ? Math.hypot(width, height) : width;
  const boxHeight = rotated ? boxWidth : height;
  const x = finiteOr(text.x, 0);
  const y = finiteOr(text.y, 0);
  return { x: x - boxWidth / 2, y: y - boxHeight / 2, width: boxWidth, height: boxHeight };
}

/** The bounds of a drawing's points, grown by its full width on every side. */
export function drawingBounds(drawing: Pick<PlayerDrawing, 'points' | 'width'>): WorldBounds {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const point of drawing.points) {
    left = Math.min(left, point.x);
    top = Math.min(top, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  const pad = drawing.width;
  return { x: left - pad, y: top - pad, width: right - left + 2 * pad, height: bottom - top + 2 * pad };
}
