/**
 * Atlas's map texts, as `TextRenderer` draws them: centred on their position, rotated
 * and scaled, with an optional background grown by its padding (`textBoxLayout`) or an outline, and
 * wrapped to its own width where it has one (`textLook.ts`). Text reaches the surface only through
 * `text`, never as markup.
 */
import {
  TEXT_LINE_SPACING, textBackground, textFontStyle, textFontWeight, textRotation, textScale,
} from '@atlas-vtt/shared/draw';
import type { PlayerText } from '../../scene/sceneTypes';
import { intersects } from '../camera';
import type { ViewSurface } from '../ViewSurface';
import type { PlayerLayer } from './layerTypes';
import { textLines, textOutline } from './textLook';

/** Measured line widths are kept between frames; the store is emptied when it grows past this. */
const MAX_MEASURED = 5000;

/** The CSS font of a text, built from the same fields PIXI uses. */
export function textFont(text: PlayerText): string {
  const style = textFontStyle(text) === 'italic' ? 'italic ' : '';
  const weight = textFontWeight(text) === 'bold' ? 'bold ' : '';
  return `${style}${weight}${text.fontSize}px ${text.fontFamily}`;
}

/** `fonts`: how many fonts have arrived so far; widths measured in the browser's stand-in for one are measured again. */
export function createTextsLayer(options: { fonts?: () => number } = {}): PlayerLayer {
  const widths = new Map<string, number>();
  /** Each text's lines, worked out once. */
  let split = new WeakMap<object, string[]>();
  let arrived = 0;
  const measure = (surface: ViewSurface, line: string, font: string): number => {
    const key = `${font}\n${line}`;
    let width = widths.get(key);
    if (width === undefined) {
      if (widths.size >= MAX_MEASURED) widths.clear();
      width = surface.measureText(line, font);
      widths.set(key, width);
    }
    return width;
  };
  return {
    draw(surface, frame): void {
      const now = options.fonts?.() ?? 0;
      if (now !== arrived) { arrived = now; widths.clear(); split = new WeakMap(); }
      for (const text of Object.values(frame.scene.texts)) {
        const font = textFont(text);
        const lines = split.get(text) ?? textLines(text, (part) => measure(surface, part, font));
        split.set(text, lines);
        const width = text.width ?? lines.reduce((widest, line) => Math.max(widest, measure(surface, line, font)), 0);
        const lineHeight = text.fontSize * TEXT_LINE_SPACING;
        const height = lines.length * lineHeight;
        const box = { x: -width / 2, y: -height / 2, width, height };
        const background = textBackground(text, box);
        const outer = background ?? box;
        const scale = textScale(text.scale);
        // Half the diagonal holds the box at any rotation.
        const reach = (Math.hypot(outer.width, outer.height) / 2) * scale;
        if (!intersects({ x: text.x - reach, y: text.y - reach, width: reach * 2, height: reach * 2 }, frame.visible)) continue;
        surface.push(text.x, text.y, textRotation(text.rotation), scale);
        if (background) {
          const style = { fill: background.color, alpha: background.alpha };
          if (background.radius) surface.roundRect(background.x, background.y, background.width, background.height, background.radius, style);
          else surface.rect(background.x, background.y, background.width, background.height, style);
        }
        const outline = textOutline(text, text.fontSize * scale * frame.zoom);
        const x = text.align === 'left' ? box.x : text.align === 'right' ? box.x + box.width : 0;
        lines.forEach((line, index) => {
          surface.text(line, x, box.y + lineHeight * (index + 0.5), { font, color: text.color, align: text.align, ...(outline ? { outline } : {}) });
        });
        surface.pop();
      }
    },
  };
}
