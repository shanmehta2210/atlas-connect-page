/**
 * How a stock Atlas 0.25 dresses a token, read as Atlas reads it (`resolveTokenLook`, AGPL-3.0-only): what the token chose itself, else what
 * the library token it was placed from has, else the ring the GM made the default. The rings come from Atlas's own API (`api.rings`);
 * an older Atlas has none, and its tokens are told as ever.
 */
import { ringPicture } from '../app/online/assets/ringPictures';
import { LOOK_LIMITS, type GivenBack, type GivenDress, type GivenEffect, type GivenLook, type GivenRing, type LookArc } from '../app/online/scene/tokenLook';

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null;
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const colorOf = (value: unknown): string | null => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null);
const numberOf = (value: unknown, otherwise: number, [least, most]: readonly [number, number]): number =>
  Math.min(most, Math.max(least, typeof value === 'number' && Number.isFinite(value) ? value : otherwise));

const STONE = 'atlas:iron';
const PLAIN = '#ffffff';
/** What Atlas's own parchment background looks like, near enough: it is drawn by Atlas and has no file. */
const PARCHMENT: [string, string] = ['#e6d8b8', '#cbb78c'];
const PARCHMENT_ID = 'atlas:vellum';

export interface AtlasRings {
  list(): readonly unknown[];
  defaultId(): string | null;
  onChange(listener: () => void): () => void;
}

/** The rings of the Atlas plugin's API; null for an Atlas without them. */
export function ringsOf(atlas: unknown): AtlasRings | null {
  const api = isObject(atlas) ? atlas.api : null;
  const rings = isObject(api) ? api.rings : null;
  return isObject(rings) && ['list', 'defaultId', 'onChange'].every((name) => typeof rings[name] === 'function') ? rings as unknown as AtlasRings : null;
}

/** A ring as `rings.list` tells it. */
function ringOf(ring: Fields): GivenRing | null {
  const picture = ringPicture(ring.picture);
  const opening = isObject(ring.opening) ? ring.opening : null;
  if (picture === null || !opening) return null;
  const builtIn = ring.builtIn === true;
  return {
    picture,
    shape: ringPicture(ring.shape),
    x: numberOf(opening.x, 0, LOOK_LIMITS.opening),
    y: numberOf(opening.y, 0, LOOK_LIMITS.opening),
    radius: numberOf(opening.radius, 0.8, LOOK_LIMITS.radius),
    ...(typeof opening.reach === 'number' ? { reach: numberOf(opening.reach, 1, LOOK_LIMITS.radius) } : {}),
    span: numberOf(ring.span, 1, LOOK_LIMITS.span),
    aspect: numberOf(ring.aspect, 1, LOOK_LIMITS.aspect),
    builtIn,
    // Atlas's stone is grey as it is; any other ring is greyed first, so that the colour is the token's and not a mixture.
    dye: ring.colouring === 'recolour' ? (ring.id === STONE ? 'tint' : 'grey') : null,
  };
}

interface KnownRing { readonly id: string; readonly given: GivenRing; readonly background: string | null }

/** The rings, asked for once and again when one came, changed or went. */
export class RingBook {
  private known: Map<string, KnownRing> | null = null;
  private readonly stop: () => void;

  constructor(private readonly rings: AtlasRings) {
    this.stop = rings.onChange(() => { this.known = null; });
  }

  get(id: string | null): KnownRing | null {
    if (id === null) return null;
    this.known ??= new Map(this.rings.list().flatMap((ring): Array<[string, KnownRing]> => {
      const given = isObject(ring) && isText(ring.id) ? ringOf(ring) : null;
      return given ? [[(ring as { id: string }).id, { id: (ring as { id: string }).id, given, background: ringPicture((ring as Fields).background) }]] : [];
    }));
    return this.known.get(id) ?? null;
  }

  defaultId(): string | null {
    const id = this.rings.defaultId();
    return isText(id) ? id : null;
  }

  dispose(): void {
    this.stop();
    this.known = null;
  }
}

/** The ring id a token wears: its own choice, its library token's, or undefined for the default (`null`: none). */
function chosenRing(token: Fields, look: Fields | null, library: Fields | null): unknown {
  if (look?.ring !== undefined) return look.ring;
  const shared = isObject(library?.look) ? library.look : null;
  if (shared?.ring !== undefined) return shared.ring;
  return (token.showRing === false && library?.look === undefined) || library?.showRing === false ? null : undefined;
}

function backOf(chosen: unknown, ring: KnownRing | null): GivenBack | null {
  const brought = ring?.background ? { picture: ring.background } : null;
  if (chosen === null) return null;
  if (!isObject(chosen)) return brought;
  // Parchment Atlas laid there by itself makes way for what the ring brings along.
  if (chosen.picture === PARCHMENT_ID) return (chosen.auto === true ? brought : null) ?? (colorOf(chosen.vellum) ? { color: colorOf(chosen.vellum)! } : { colors: PARCHMENT });
  const color = colorOf(chosen.colour);
  if (color) return { color };
  if (Array.isArray(chosen.gradient)) {
    const [top, bottom] = chosen.gradient.map(colorOf);
    return top && bottom ? { colors: [top, bottom] } : null;
  }
  return isText(chosen.picture) ? { picture: chosen.picture } : null;
}

function overOf(chosen: unknown): LookArc | { picture: string } | null {
  if (chosen === 'top') return { at: 0, width: 180 };
  if (!isObject(chosen)) return null;
  if ('mask' in chosen) return isText(chosen.mask) ? { picture: chosen.mask } : null;
  if (typeof chosen.at !== 'number' || typeof chosen.width !== 'number') return null;
  const strokes = Array.isArray(chosen.erasures) ? chosen.erasures.filter((stroke): stroke is number[] => Array.isArray(stroke) && stroke.every((n) => typeof n === 'number')) : [];
  const width = chosen.width >= 350 ? 360 : numberOf(chosen.width, 180, [20, 340]);
  return { at: ((chosen.at % 360) + 360) % 360, width, ...(strokes.length > 0 ? { erased: strokes.map((stroke) => [...stroke]) } : {}) };
}

const effectsOf = (chosen: unknown): GivenEffect[] => (Array.isArray(chosen) ? chosen : []).slice(0, LOOK_LIMITS.effects).flatMap((effect: unknown) =>
  (isObject(effect) && isText(effect.picture)
    ? [{ picture: effect.picture, span: numberOf(effect.span, 1, LOOK_LIMITS.span), front: effect.at === 'front', dyed: effect.tint === true }] : []));

/** `token` as Atlas dresses it, with `library` the library token it was placed from. */
export function lookOf(token: unknown, library: unknown, rings: Pick<RingBook, 'get' | 'defaultId'>): GivenLook | null {
  if (!isObject(token)) return null;
  const shared = isObject(library) ? library : null;
  const own = isObject(token.look) ? token.look : null;
  const theirs = isObject(shared?.look) ? shared.look : null;
  const field = (name: string): unknown => (own?.[name] === undefined ? theirs?.[name] : own[name]);
  const chosen = chosenRing(token, own, shared);
  const standard = rings.defaultId();
  const wanted = chosen === undefined ? standard : isText(chosen) ? chosen : null;
  const ring = wanted === null ? null : rings.get(wanted) ?? (standard === null ? null : rings.get(standard) ?? rings.get(STONE));
  const own2 = (value: unknown): string | null => { const color = colorOf(value); return color === PLAIN ? null : color; };
  const color = own2(token.ringColor) ?? own2(field('colour'));
  const placed = field('art');
  // A place without a picture counts for nothing, as in Atlas.
  const art = isObject(placed) && isText(placed.picture) ? {
    picture: placed.picture,
    scale: numberOf(placed.scale, 1, LOOK_LIMITS.scale), x: numberOf(placed.x, 0, LOOK_LIMITS.shift), y: numberOf(placed.y, 0, LOOK_LIMITS.shift),
  } : null;
  const dress: GivenDress = {
    ring: ring?.given ?? null,
    back: backOf(field('background'), ring),
    art,
    over: ring ? overOf(field('over')) : null,
    effects: effectsOf(field('effects')),
  };
  const asEver = (ring === null || ring.id === STONE) && !dress.back && !dress.art && !dress.over && dress.effects.length === 0;
  return { ring: ring ? color ?? PLAIN : null, dress: asEver ? null : dress };
}

/** Finds the library token a placed one came from as Atlas does: by its `assetId`, or by its art where it has none. */
export function libraryLookup(assets: readonly unknown[]): (token: unknown) => unknown {
  let byId: Map<unknown, unknown> | null = null;
  let byArt: Map<unknown, unknown> | null = null;
  const index = (key: string): Map<unknown, unknown> => {
    const found = new Map<unknown, unknown>();
    for (const asset of assets) if (isObject(asset) && !found.has(asset[key])) found.set(asset[key], asset);
    return found;
  };
  return (token) => {
    if (!isObject(token)) return null;
    if (token.assetId !== undefined) return (byId ??= index('id')).get(token.assetId) ?? null;
    return (byArt ??= index('imagePath')).get(token.imagePath) ?? null;
  };
}
