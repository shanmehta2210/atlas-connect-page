/**
 * The light of a lit scene as two small pictures of the whole map (`layers/lampsLayer.ts` lays them over it): what the map is multiplied by, and where a
 * lamp makes it brighter than it is. The sums are Atlas's own (`lightingConstants`): a lamp's two ranges, the glow round its flame, its fade to nothing at
 * the dim radius, lamps that add up but ease off (`LIGHT_CEILING`), the exposure, all in linear light on top of the ambient. Worked out here and not on the
 * graphics card, so it looks the same on every phone and costs no graphics context; it is done once per change of the light. Pure.
 */
import { lightingConstants } from '../../../../packages/atlas-shared/src/index';
import type { PlayerLamp, PlayerLight } from '../scene/sceneTypes';

const { EXPOSURE, HALO, LIGHT_CEILING, LIGHT_LEVELS, lightFade } = lightingConstants;

/** The pictures' long side, in pixels, at most: light has nothing finer to show than the edge of a shadow, which this leaves a little soft, as a flame does. */
export const LIGHT_PICTURE_SIDE = 512;
/**
 * Floor the party remembers, as strongly as this (linear light) and with this share of its colours gone, so it reads at once as not seen now. Atlas shows
 * it at 0.07 and all grey; the GM asked for a little more of both. Floor in sight is never darker, so a light fades into what is remembered around it.
 */
export const REMEMBERED = { light: 0.15, greyed: 0.5 } as const;
/** Tokens and floor in sight are never darker than this where the party keeps no memory: they can still be made out. */
const LEAST_LIGHT = 0.02;
/** Floor in sight that no light falls on, where a sense sees in the dark. */
export const LEAST_BEYOND = 0.25;
/** How bright a colour is to the eye, per channel (Atlas's `LUMA`). */
const LUMA = [0.2126, 0.7152, 0.0722] as const;
/** The display's own curve, near enough: colours are blended as the screen shows them, so light is laid on as its own colour there. */
const GAMMA = 2.2;
/** How much brighter than itself `ViewSurface.light` can make a dark tone at the most (a soft light of white on a tone of a fifth). */
const MOST_LIFT = 2.24;
/** Samples of one lamp's falloff, evenly over the square of the distance. */
const FALLOFF_SAMPLES = 1024;
/** Samples of the display's curve, from no light to the most that can be shown. */
const TONE_SAMPLES = 4096;
const MOST_LIGHT = MOST_LIFT ** GAMMA;

export interface LightPicture {
  width: number;
  height: number;
  /** RGBA: what the map is multiplied by. */
  dim: Uint8ClampedArray;
  /** RGBA: how much brighter than itself it gets, from mid-grey (not at all) to white; null when nowhere. */
  lift: Uint8ClampedArray | null;
  /** RGBA: a grey whose alpha is the share of its colours the map loses; null when nowhere. */
  wash: Uint8ClampedArray | null;
  /** The light itself, linear and exposed, red, green and blue; the fourth is how bright the strongest lamp would be at its bright level (`floorPainter.ts`). */
  light: Float32Array;
  /** The ambient light in it, as the eye takes it; per pixel where zones have their own. */
  ambient: number;
  ambients: Float32Array | null;
}

/** Light as the eye takes it, all three channels together. */
const luma = (red: number, green: number, blue: number): number => red * LUMA[0] + green * LUMA[1] + blue * LUMA[2];

/** What the three pictures hold where the floor is only remembered, as colours to fill them with. */
export function rememberedLook(): { dim: string; lift: string; wash: string } {
  const tone = displayTones().dim[toneOf(REMEMBERED.light)]!;
  return { dim: `rgb(${tone}, ${tone}, ${tone})`, lift: `rgb(${NO_LIFT}, ${NO_LIFT}, ${NO_LIFT})`, wash: `rgba(128, 128, 128, ${REMEMBERED.greyed})` };
}

/** How much of a lamp's light is left `distance` from it (Atlas's light map): its bright and dim level with a soft knee between, the glow, the fade. */
export function lampLevel({ bright, dim }: Pick<PlayerLamp, 'bright' | 'dim'>, distance: number): number {
  const knee = (distance / Math.max(bright, 1)) ** 4;
  const level = LIGHT_LEVELS.dim + (LIGHT_LEVELS.bright - LIGHT_LEVELS.dim) / (1 + knee);
  const glow = Math.max(Math.max(bright, dim * 0.25) * HALO.size, 1);
  return (level + HALO.gain * Math.exp(-(distance * distance) / (2 * glow * glow))) * lightFade(bright, dim, distance);
}

/** What several lamps give together, as a share of their sum: the strongest whole, what the others add easing off (Atlas's `LIGHT_CEILING`). */
export function easedShare(strongest: number, all: number): number {
  if (!(all > 0) || !(strongest > 0)) return 0;
  const rest = Math.max(0, all - strongest);
  return (strongest + rest / (1 + rest / (LIGHT_CEILING.reach * strongest))) / all;
}

export function lightPicture(light: PlayerLight, lamps: Iterable<PlayerLamp>, map: { width: number; height: number }, side = LIGHT_PICTURE_SIDE): LightPicture {
  const scale = Math.min(1, side / Math.max(map.width, map.height));
  const width = Math.max(1, Math.round(map.width * scale));
  const height = Math.max(1, Math.round(map.height * scale));
  const sheet: Sheet = { width, height, scale, left: width, top: height, right: 0, bottom: 0 };
  const values = addUp(lamps, sheet);
  const ambients = addAmbient(values, light, sheet);
  soften(values, sheet);
  const least = light.beyond === true ? LEAST_BEYOND : light.past ? REMEMBERED.light : LEAST_LIGHT;
  return { ...developed(values, sheet, light.ambient, least), light: values, ambient: luma(...light.ambient), ambients };
}

/** A picture in the making: its size, the pixels per world pixel, and the part of it that has more than the ambient light (`right` and `bottom` past it). */
interface Sheet {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The lamps' light in every pixel, linear and exposed: red, green, blue, and what the strongest gives at its bright level. */
function addUp(lamps: Iterable<PlayerLamp>, sheet: Sheet): Float32Array {
  const { width, height, scale } = sheet;
  const sum = new Float32Array(width * height * 4);
  // Most lamps of a map are of a few kinds: those of one kind fall off alike.
  const kinds = new Map<string, Float32Array>();
  for (const lamp of lamps) {
    const { bright, dim, breadth = 0 } = lamp;
    const [red, green, blue] = lamp.color.map((channel) => channel * EXPOSURE) as [number, number, number];
    const reach = breadth + dim;
    const kind = `${bright} ${dim} ${breadth}`;
    const falloff = kinds.get(kind) ?? falloffOf(lamp);
    kinds.set(kind, falloff);
    const perSquare = FALLOFF_SAMPLES / (reach * reach);
    const strength = luma(red, green, blue);
    eachSpan(lamp.reach, sheet, (row, from, to) => {
      const dy = (row + 0.5) / scale - lamp.y;
      for (let col = from; col < to; col++) {
        const dx = (col + 0.5) / scale - lamp.x;
        const sample = (dx * dx + dy * dy) * perSquare;
        if (sample >= FALLOFF_SAMPLES) continue;
        const level = falloff[(sample | 0) * 2]!;
        const at = (row * width + col) * 4;
        sum[at] = sum[at]! + red * level;
        sum[at + 1] = sum[at + 1]! + green * level;
        sum[at + 2] = sum[at + 2]! + blue * level;
        const own = falloff[(sample | 0) * 2 + 1]! * strength;
        if (own > sum[at + 3]!) sum[at + 3] = own;
      }
    });
  }
  for (let row = sheet.top; row < sheet.bottom; row++) {
    for (let at = row * width + sheet.left; at < row * width + sheet.right; at++) {
      const all = luma(sum[at * 4]!, sum[at * 4 + 1]!, sum[at * 4 + 2]!);
      const strongest = sum[at * 4 + 3]!;
      if (!(all > strongest)) continue;
      const share = easedShare(strongest, all);
      sum[at * 4] = sum[at * 4]! * share;
      sum[at * 4 + 1] = sum[at * 4 + 1]! * share;
      sum[at * 4 + 2] = sum[at * 4 + 2]! * share;
    }
  }
  return sum;
}

/**
 * A lamp's level from its middle to the end of its reach, evenly over the square of the distance: no roots to take per pixel. Each with what it would be at
 * the lamp's bright level, by which Atlas tones it and measures lamps against each other.
 */
function falloffOf(lamp: PlayerLamp): Float32Array {
  const { bright, dim, breadth = 0 } = lamp;
  const levels = new Float32Array((FALLOFF_SAMPLES + 1) * 2);
  for (let at = 0; at <= FALLOFF_SAMPLES; at++) {
    const distance = Math.max(0, Math.sqrt(at / FALLOFF_SAMPLES) * (breadth + dim) - breadth);
    levels[at * 2] = lampLevel(lamp, distance);
    levels[at * 2 + 1] = Math.max(levels[at * 2]!, LIGHT_LEVELS.bright * lightFade(bright, dim, distance));
  }
  return levels;
}

/** The ambient light under the lamps', each zone its own, a later zone over an earlier. Answers with it alone, as the eye takes it, where there are zones. */
function addAmbient(values: Float32Array, light: PlayerLight, sheet: Sheet): Float32Array | null {
  const { width } = sheet;
  const zones = light.zones ?? [];
  const zoneAt = zones.length > 0 ? new Uint8Array(width * sheet.height) : null;
  zones.forEach(({ area }, index) => eachSpan(area, sheet, (row, from, to) => zoneAt!.fill(index + 1, row * width + from, row * width + to)));
  // One pixel more on every side: the edge of the light softens into it.
  sheet.left = Math.max(0, sheet.left - 1);
  sheet.top = Math.max(0, sheet.top - 1);
  sheet.right = Math.min(width, sheet.right + 1);
  sheet.bottom = Math.min(sheet.height, sheet.bottom + 1);
  const ambient = [light.ambient, ...zones.map((zone) => zone.ambient)];
  const lumas = ambient.map((own) => luma(...own));
  const alone = zoneAt ? new Float32Array(width * sheet.height) : null;
  for (let at = 0; at < width * sheet.height; at++) {
    const zone = zoneAt ? zoneAt[at]! : 0;
    const own = ambient[zone]!;
    values[at * 4] = values[at * 4]! + own[0];
    values[at * 4 + 1] = values[at * 4 + 1]! + own[1];
    values[at * 4 + 2] = values[at * 4 + 2]! + own[2];
    if (alone) alone[at] = lumas[zone]!;
  }
  return alone;
}

/** Every run of pixels, `from` up to `to`, whose middles lie inside an outline of flat world `x, y`, row by row; the sheet's lit part grows by them. */
function eachSpan(outline: readonly number[], sheet: Sheet, visit: (row: number, from: number, to: number) => void): void {
  const { width, height, scale } = sheet;
  const count = outline.length;
  let top = Infinity;
  let bottom = -Infinity;
  for (let at = 1; at < count; at += 2) {
    top = Math.min(top, outline[at]!);
    bottom = Math.max(bottom, outline[at]!);
  }
  const last = Math.min(height - 1, Math.ceil(bottom * scale));
  for (let row = Math.max(0, Math.floor(top * scale)); row <= last; row++) {
    const y = (row + 0.5) / scale;
    const crossings: number[] = [];
    for (let at = 0, before = count - 2; at < count; before = at, at += 2) {
      const ay = outline[before + 1]!;
      const by = outline[at + 1]!;
      if ((ay > y) !== (by > y)) crossings.push(outline[before]! + ((outline[at]! - outline[before]!) * (y - ay)) / (by - ay));
    }
    crossings.sort((a, b) => a - b);
    for (let at = 0; at + 1 < crossings.length; at += 2) {
      const from = Math.max(0, Math.ceil(crossings[at]! * scale - 0.5));
      const to = Math.min(width, Math.ceil(crossings[at + 1]! * scale - 0.5));
      if (from >= to) continue;
      sheet.left = Math.min(sheet.left, from);
      sheet.right = Math.max(sheet.right, to);
      sheet.top = Math.min(sheet.top, row);
      sheet.bottom = Math.max(sheet.bottom, row + 1);
      visit(row, from, to);
    }
  }
}

/** Each pixel with half of its neighbours', along and then across: a shadow's edge has no steps left. Row by row both times, as they lie in memory. */
function soften(values: Float32Array, { width, left, top, right, bottom }: Sheet): void {
  const length = (right - left) * 4;
  if (length <= 0) return;
  for (let row = top; row < bottom; row++) {
    const start = (row * width + left) * 4;
    for (let channel = 0; channel < 4; channel++) {
      let before = values[start + channel]!;
      for (let at = start + channel; at < start + length; at += 4) {
        const own = values[at]!;
        const after = at + 4 < start + length ? values[at + 4]! : own;
        values[at] = (before + 2 * own + after) / 4;
        before = own;
      }
    }
  }
  const above = values.slice((top * width + left) * 4, (top * width + left) * 4 + length);
  for (let row = top; row < bottom; row++) {
    const start = (row * width + left) * 4;
    const below = row + 1 < bottom ? width * 4 : 0;
    for (let place = 0; place < length; place++) {
      const own = values[start + place]!;
      values[start + place] = (above[place]! + 2 * own + values[start + place + below]!) / 4;
      above[place] = own;
    }
  }
}

/** Linear light as the pictures, nowhere darker than `least`: what a light lacks of it is made up in grey, as Atlas fades a light into the memory beneath. */
function developed(light: Float32Array, { width, height, left, top, right, bottom }: Sheet, ambient: readonly number[], least: number): Pick<LightPicture, 'width' | 'height' | 'dim' | 'lift' | 'wash'> {
  const tones = displayTones();
  const dim = new Uint8ClampedArray(width * height * 4);
  const lift = new Uint8ClampedArray(width * height * 4);
  const wash = new Uint8ClampedArray(width * height * 4);
  let lifted = false;
  let washed = false;
  const pixel = (red: number, green: number, blue: number, out: number): void => {
    const raise = Math.max(0, least - luma(red, green, blue));
    const r = toneOf(red + raise);
    const g = toneOf(green + raise);
    const b = toneOf(blue + raise);
    dim[out] = tones.dim[r]!;
    dim[out + 1] = tones.dim[g]!;
    dim[out + 2] = tones.dim[b]!;
    dim[out + 3] = 255;
    lift[out] = tones.lift[r]!;
    lift[out + 1] = tones.lift[g]!;
    lift[out + 2] = tones.lift[b]!;
    lift[out + 3] = 255;
    lifted ||= Math.max(r, g, b) > tones.plain;
    wash[out] = wash[out + 1] = wash[out + 2] = 128;
    wash[out + 3] = raise > 0 ? 255 * REMEMBERED.greyed * (raise / least) : 0;
    washed ||= raise > 0;
  };
  // The ambient light everywhere first, one pixel of it copied to all.
  pixel(ambient[0]!, ambient[1]!, ambient[2]!, 0);
  for (const picture of [dim, lift, wash]) {
    const pixels = new Uint32Array(picture.buffer);
    pixels.fill(pixels[0]!);
  }
  for (let row = top; row < bottom; row++) {
    for (let at = row * width + left; at < row * width + right; at++) pixel(light[at * 4]!, light[at * 4 + 1]!, light[at * 4 + 2]!, at * 4);
  }
  return { width, height, dim, lift: lifted ? lift : null, wash: washed ? wash : null };
}

/** The sample of the display's curve for a strength of light. */
const toneOf = (light: number): number => Math.min(TONE_SAMPLES, (light * (TONE_SAMPLES / MOST_LIGHT) + 0.5) | 0);

/** Mid-grey: a soft light of it changes nothing. */
const NO_LIFT = 128;
interface Tones {
  dim: Uint8ClampedArray;
  lift: Uint8ClampedArray;
  /** The last sample that brightens nothing. */
  plain: number;
}
let tonesOnce: Tones | null = null;

/** What each strength of light is in the two pictures. */
function displayTones(): Tones {
  if (tonesOnce) return tonesOnce;
  const dim = new Uint8ClampedArray(TONE_SAMPLES + 1);
  const lift = new Uint8ClampedArray(TONE_SAMPLES + 1);
  for (let at = 0; at <= TONE_SAMPLES; at++) {
    const shown = ((at / TONE_SAMPLES) * MOST_LIGHT) ** (1 / GAMMA);
    dim[at] = Math.min(1, shown) * 255;
    lift[at] = NO_LIFT + (Math.max(0, shown - 1) / (MOST_LIFT - 1)) * (255 - NO_LIFT);
  }
  tonesOnce = { dim, lift, plain: lift.lastIndexOf(NO_LIFT) };
  return tonesOnce;
}

