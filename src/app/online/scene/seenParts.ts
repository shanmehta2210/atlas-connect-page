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
/** A letter's width where nothing can be measured, and how far beside its place it may stand then or by another font's measure. */
const LETTER_WIDTH = 0.52;
const LETTER_SLACK = 0.75;
/** Letters of one text judged one by one: those of a longer one in groups. */
const MOST_LETTERS = 400;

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

/** Stands in for a covered letter: one about as wide, so what is seen of the text stays where it is. */
function standIn(letter: string): string {
  if (/\s/.test(letter)) return letter;
  const like = /[iIl1jtfr.,:;'!|()[\]-]/.test(letter) ? 'l' : /[mwMW]/.test(letter) ? 'm' : /[A-Z0-9]/.test(letter) ? 'O' : 'o';
  // As long as what it stands for: the places a text breaks at are counted in it.
  return like.repeat(letter.length);
}

let canvas: CanvasRenderingContext2D | null | undefined;

/** How far each letter of `line` begins from the line's start, in font sizes, with the line's whole length last. */
function lettersAt(line: readonly string[], text: TextElement): number[] {
  if (canvas === undefined) canvas = typeof createEl === 'undefined' ? null : createEl('canvas').getContext('2d');
  const measured = canvas;
  if (measured) measured.font = `${text.italic === true ? 'italic ' : ''}${text.bold === true ? 'bold ' : ''}100px ${textOr(text.fontFamily, 'sans-serif')}`;
  const places = [0];
  for (const letter of line) places.push(places[places.length - 1]! + (measured ? measured.measureText(letter).width / 100 : letter.length * LETTER_WIDTH));
  return places;
}

/** Where a text breaks that Atlas noted no breaks for: before each word that would not fit its line any more. */
function breaksIn(letters: readonly string[], text: TextElement, room: number): Set<number> {
  const at = new Set<number>();
  const places = lettersAt(letters.map((letter) => (letter === '\n' ? '' : letter)), text);
  let place = 0;
  let line = 0;
  let word = 0;
  let wordPlace = 0;
  letters.forEach((letter, index) => {
    if (/\s/.test(letter)) {
      word = index + 1;
      wordPlace = place + letter.length;
      if (letter === '\n') line = word;
    } else if (places[index + 1]! - places[line]! > room && word > line) {
      at.add(wordPlace);
      line = word;
    }
    place += letter.length;
  });
  return at;
}

/**
 * The words of a text players see only a part of, every letter they do not see replaced (`standIn`): the darkness on
 * their page covers those, and what it covers is not to be read out of the page either. A letter counts as seen where
 * any place it may stand on is.
 */
export function seenLetters(text: TextElement, visible: Shows): string {
  const whole = textOr(text.text, '');
  const { breaks } = text as { breaks?: unknown };
  const size = positiveOr(text.fontSize, DEFAULT_FONT_SIZE);
  const room = positiveOrNull(text.width);
  const letters = [...whole];
  const at = room === null ? new Set() : Array.isArray(breaks) ? new Set(breaks as unknown[]) : breaksIn(letters, text, room / size);
  /** The letters of each line, by their place in the text. */
  const lines: number[][] = [[]];
  let place = 0;
  letters.forEach((letter, index) => {
    if (at.has(place) && place > 0) lines.push([]);
    if (letter === '\n') lines.push([]);
    else lines[lines.length - 1]!.push(index);
    place += letter.length;
  });
  const scale = positiveOr(text.scale, 1);
  const angle = (finiteOr(text.rotation, 0) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle) * scale, Math.sin(angle) * scale];
  const seenAt = (dx: number, dy: number): boolean => seen(visible, finiteOr(text.x, 0) + dx * cos - dy * sin, finiteOr(text.y, 0) + dx * sin + dy * cos);
  const placed = lines.map((line) => lettersAt(line.map((index) => letters[index]!), text));
  const block = room ?? Math.max(...placed.map((places) => places[places.length - 1]!)) * size;
  const step = Math.max(1, Math.ceil(whole.length / MOST_LETTERS));
  const slack = LETTER_SLACK * size;
  const shown = [...letters];
  lines.forEach((line, row) => {
    const places = placed[row]!;
    const length = places[places.length - 1]! * size;
    const start = text.align === 'left' ? -block / 2 : text.align === 'right' ? block / 2 - length : -length / 2;
    const middle = (row - (lines.length - 1) / 2) * size * TEXT_LINE_HEIGHT;
    for (let i = 0; i < line.length; i += step) {
      const from = start + places[i]! * size;
      const to = start + places[Math.min(line.length, i + step)]! * size;
      if ([from - slack, from, (from + to) / 2, to, to + slack].some((x) => [-0.6, 0, 0.6].some((up) => seenAt(x, middle + up * size)))) continue;
      for (const index of line.slice(i, i + step)) shown[index] = standIn(letters[index]!);
    }
  });
  return shown.join('');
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
