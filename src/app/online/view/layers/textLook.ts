/**
 * A map text's lines and outline as Atlas 0.24 draws them: a text with a width of its own is wrapped to it, at the places
 * Atlas noted (`breaks`) or, without them, between words; the outline is dark round a light colour and light round a dark
 * one, a tenth of the letters' size wide. Pure.
 */
import type { PlayerText } from '../../scene/sceneTypes';

const OUTLINE = { dark: 'rgba(21, 18, 15, 0.85)', light: 'rgba(247, 241, 227, 0.85)', share: 0.1, fromPixels: 12 } as const;
/** From this brightness on a colour gets the dark outline. */
const BRIGHT = 0.179;

/** A colour's brightness to the eye (its relative luminance); a colour that is no `#rrggbb` counts as bright. */
function brightness(color: string): number {
  const parts = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color);
  if (!parts) return 1;
  const [r, g, b] = [parts[1]!, parts[2]!, parts[3]!].map((part) => {
    const share = Number.parseInt(part, 16) / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** The outline of a text that has one; none for letters under twelve pixels on screen, which it would only smear. */
export function textOutline(text: Pick<PlayerText, 'outline' | 'color' | 'fontSize'>, onScreen: number): { color: string; width: number } | undefined {
  if (!text.outline || onScreen < OUTLINE.fromPixels) return undefined;
  return { color: brightness(text.color) >= BRIGHT ? OUTLINE.dark : OUTLINE.light, width: OUTLINE.share * text.fontSize };
}

/** Breaks a line between words so that each part is no wider than `width`; a longer word stands alone. */
function wrapped(line: string, width: number, measure: (part: string) => number): string[] {
  const parts: string[] = [];
  let current = '';
  for (const word of line.split(/(?<=[ \t])(?=[^ \t])/)) {
    if (current !== '' && measure((current + word).trimEnd()) > width) { parts.push(current.trimEnd()); current = ''; }
    current += word;
  }
  return [...parts, current];
}

export function textLines(text: Pick<PlayerText, 'text' | 'width' | 'breaks'>, measure: (part: string) => number): string[] {
  const lines: string[] = [];
  let start = 0;
  for (const match of [...text.text.matchAll(/\r\n|\r|\n/g), null]) {
    const end = match ? match.index : text.text.length;
    if (text.width === null) lines.push(text.text.slice(start, end));
    else if (text.breaks) {
      const inside = text.breaks.filter((at) => at > start && at < end);
      [...inside, end].forEach((at, index) => {
        const part = text.text.slice(inside[index - 1] ?? start, at);
        lines.push(at === end ? part : part.replace(/[ \t]+$/, ''));
      });
    } else lines.push(...wrapped(text.text.slice(start, end), text.width, measure));
    start = end + (match?.[0].length ?? 0);
  }
  return lines;
}
