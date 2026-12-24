/**
 * The fonts of the GM's map texts. Atlas brings its own (medieval, sci-fi, typewriter), which a player's browser has not
 * got: the page asks for each by its name (`font-request`), and the GM's side answers with what its own style sheets hold
 * of it (`font`, one message per face). Their names, limits and checks. Pure.
 */
import type { PlayerText } from '../scene/sceneTypes';

export const TEXT_FONT_LIMITS = {
  name: 80,
  /** A face's bytes in base64: what fits one message with room to spare (Atlas's largest is 95 000). */
  data: 220_000,
  faces: 4,
  requests: 8,
  requestsWindowMs: 5000,
} as const;

/** One face of a font: its file in base64, and the weight and style it is for (CSS). */
export interface FontFaceFile {
  family: string;
  data: string;
  weight?: string;
  style?: string;
}

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded']);
const isName = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= TEXT_FONT_LIMITS.name;
const isTrait = (value: unknown): boolean => value === undefined || (typeof value === 'string' && /^[a-z\d ]{1,24}$/.test(value));

export const isFontName = isName;

export function isFontFace(value: Record<string, unknown>): boolean {
  return isName(value.family) && typeof value.data === 'string' && value.data.length <= TEXT_FONT_LIMITS.data && /^[A-Za-z\d+/]+={0,2}$/.test(value.data)
    && isTrait(value.weight) && isTrait(value.style);
}

/** The font a CSS list names first, without its quotes; null for none and for one every browser has. */
export function firstFamily(list: string): string | null {
  const name = (list.split(',')[0] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  return isName(name) && !GENERIC.has(name.toLowerCase()) ? name : null;
}

/** The fonts a scene's texts are written in. */
export const familiesOf = (texts: Readonly<Record<string, Pick<PlayerText, 'fontFamily'>>>): Set<string> =>
  new Set(Object.values(texts).flatMap((text) => firstFamily(text.fontFamily) ?? []));
