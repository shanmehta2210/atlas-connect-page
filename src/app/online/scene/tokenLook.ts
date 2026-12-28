/**
 * How a token is dressed since Atlas 0.25 (`token.look`): which ring it wears, what lies behind its art, how the art sits in the ring and
 * where it reaches over it. The GM's side hands it over with vault paths (`GivenLook`); players get it with asset ids (`PlayerTokenLook`),
 * and only for a token that is not dressed as ever: Atlas's stone ring around the art, which `ring` alone tells.
 */
import { isAssetId } from '../assets/assetIds';
import type { AssetIds } from './sceneContracts';

/** Art over the ring: `at` degrees clockwise from the top is the middle of a stretch `width` degrees wide; `erased` is what the GM rubbed out of it, each `[radius, x, y, …]` in ten-thousandths of the art's longer side from its middle. */
export interface LookArc { at: number; width: number; erased?: number[][] }

/** Where a ring leaves the art to be seen, in half widths of its picture from the picture's middle. `reach`: how far an opening that is no circle goes. */
export interface LookOpening { x: number; y: number; radius: number; reach?: number }

export interface GivenRing extends LookOpening {
  picture: string;
  /** An opening that is no circle: a picture as large as the ring's, opaque where the art may show. */
  shape: string | null;
  /** The picture's width in token widths, and its height by its width. */
  span: number;
  aspect: number;
  /** One of Atlas's own: centred on its picture, its art as wide as ever. */
  builtIn: boolean;
  /** How the token's colour dyes it: over its own colours, over its greys, or not. */
  dye: 'tint' | 'grey' | null;
}

export type GivenBack = { color: string } | { colors: [string, string] } | { picture: string };
export interface GivenEffect { picture: string; span: number; front: boolean; dyed: boolean }

export interface GivenDress {
  ring: GivenRing | null;
  back: GivenBack | null;
  /** A picture of its own in place of the token's, and where it lies: `scale` 1 is as wide as the token, `x` and `y` are in token widths. */
  art: { picture: string; scale: number; x: number; y: number } | null;
  over: LookArc | { picture: string } | null;
  effects: GivenEffect[];
}

/** `ring` as `PlayerToken.ring`; `dress` null for a token dressed as ever. */
export interface GivenLook { ring: string | null; dress: GivenDress | null }

export interface PlayerRing extends LookOpening { image: string; shape?: string; span: number; aspect: number; builtIn?: true; dye?: 'tint' | 'grey' }
export type PlayerBack = { color: string } | { colors: [string, string] } | { image: string };
export interface PlayerEffect { image: string; span: number; front?: true; dyed?: true }

export interface PlayerTokenLook {
  ring?: PlayerRing;
  back?: PlayerBack;
  art?: { image: string; scale: number; x: number; y: number };
  over?: LookArc | { mask: string };
  effects?: PlayerEffect[];
}

export const LOOK_LIMITS = {
  effects: 4,
  scale: [0.5, 3],
  shift: [-3, 3],
  span: [0.5, 3],
  aspect: [0.1, 10],
  opening: [-10, 10],
  radius: [0, 10],
  width: [0, 360],
  /** Numbers in all the rubbed-out strokes of one token (Atlas keeps as many). */
  erased: 8192,
  stroke: 10_000,
} as const;

/** `given` for players. A picture without a fingerprint yet is left out; a ring without one leaves the stone ring in its place until it has. */
export function projectLook(given: GivenDress | null, assets: Pick<AssetIds, 'idFor'>): PlayerTokenLook | null {
  if (!given) return null;
  const look: PlayerTokenLook = {};
  if (given.ring) {
    const { picture, shape, span, aspect, builtIn, dye, x, y, radius, reach } = given.ring;
    const image = assets.idFor(picture);
    const cutter = shape === null ? null : assets.idFor(shape);
    if (image) look.ring = { image, x, y, radius, ...(reach !== undefined ? { reach } : {}), span, aspect, ...(cutter ? { shape: cutter } : {}), ...(builtIn ? { builtIn: true as const } : {}), ...(dye ? { dye } : {}) };
  }
  if (given.back && 'picture' in given.back) {
    const image = assets.idFor(given.back.picture);
    if (image) look.back = { image };
  } else if (given.back) look.back = given.back;
  if (given.art) {
    const { picture, ...place } = given.art;
    const image = assets.idFor(picture);
    if (image) look.art = { image, ...place };
  }
  if (given.over && 'picture' in given.over) {
    const mask = assets.idFor(given.over.picture);
    if (mask) look.over = { mask };
  } else if (given.over) look.over = given.over;
  const effects = given.effects.slice(0, LOOK_LIMITS.effects).flatMap(({ picture, span, front, dyed }) => {
    const image = assets.idFor(picture);
    return image ? [{ image, span, ...(front ? { front: true as const } : {}), ...(dyed ? { dyed: true as const } : {}) }] : [];
  });
  if (effects.length > 0) look.effects = effects;
  return Object.keys(look).length > 0 ? look : null;
}

/** The pictures a look is made of. */
export function lookAssetIds(look: PlayerTokenLook | undefined): string[] {
  if (!look) return [];
  const back = look.back && 'image' in look.back ? look.back.image : null;
  const mask = look.over && 'mask' in look.over ? look.over.mask : null;
  return [look.ring?.image, look.ring?.shape, back, look.art?.image, mask, ...(look.effects ?? []).map(({ image }) => image)].filter((id): id is string => isAssetId(id));
}

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const within = ([least, most]: readonly [number, number]) => (value: unknown): value is number => typeof value === 'number' && value >= least && value <= most;
const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const only = (value: unknown, ...allowed: unknown[]): boolean => value === undefined || allowed.includes(value);
const idOrNone = (value: unknown): boolean => value === undefined || isAssetId(value);

const isRing = (ring: unknown): boolean => isFields(ring) && isAssetId(ring.image) && idOrNone(ring.shape)
  && within(LOOK_LIMITS.opening)(ring.x) && within(LOOK_LIMITS.opening)(ring.y) && within(LOOK_LIMITS.radius)(ring.radius)
  && (ring.reach === undefined || within(LOOK_LIMITS.radius)(ring.reach))
  && within(LOOK_LIMITS.span)(ring.span) && within(LOOK_LIMITS.aspect)(ring.aspect) && only(ring.builtIn, true) && only(ring.dye, 'tint', 'grey');

const isBack = (back: unknown): boolean => isFields(back)
  && (isColor(back.color) || isAssetId(back.image) || (Array.isArray(back.colors) && back.colors.length === 2 && back.colors.every(isColor)));

const isPlace = (art: unknown): boolean => isFields(art) && isAssetId(art.image) && within(LOOK_LIMITS.scale)(art.scale)
  && within(LOOK_LIMITS.shift)(art.x) && within(LOOK_LIMITS.shift)(art.y);

function isErased(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  let left: number = LOOK_LIMITS.erased;
  return value.every((stroke) => Array.isArray(stroke) && stroke.length >= 3 && stroke.length % 2 === 1 && (left -= stroke.length) >= 0
    && stroke.every(within([-LOOK_LIMITS.stroke, LOOK_LIMITS.stroke])) && (stroke[0] as number) > 0);
}

const isOver = (over: unknown): boolean => isFields(over)
  && (isAssetId(over.mask) || (within(LOOK_LIMITS.width)(over.at) && within(LOOK_LIMITS.width)(over.width) && (over.erased === undefined || isErased(over.erased))));

const isEffect = (effect: unknown): boolean => isFields(effect) && isAssetId(effect.image) && within(LOOK_LIMITS.span)(effect.span) && only(effect.front, true) && only(effect.dyed, true);

/** A look as the wire may carry it. */
export function isTokenLook(value: unknown): value is PlayerTokenLook {
  return isFields(value) && (value.ring === undefined || isRing(value.ring)) && (value.back === undefined || isBack(value.back))
    && (value.art === undefined || isPlace(value.art)) && (value.over === undefined || isOver(value.over))
    && (value.effects === undefined || (Array.isArray(value.effects) && value.effects.length <= LOOK_LIMITS.effects && value.effects.every(isEffect)));
}
