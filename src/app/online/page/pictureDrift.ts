/**
 * How the picture of a place fills the players' screen and slowly moves on it, so a still picture has a little life:
 * it covers the screen whatever its shape, glides along the side that does not fit (a wide picture on an upright phone
 * is shown whole in time) and comes a touch nearer. Worked out here, without a page, for the tests.
 */
export interface Size { width: number; height: number }

export interface Drift {
  /** The picture's size on the page, CSS pixels: at least the screen's both ways. */
  width: number;
  height: number;
  /** How far it glides to either side of the middle. */
  x: number;
  y: number;
  /** How near it comes at the far end of its way. */
  zoom: number;
  /** One way, in milliseconds; then back. */
  duration: number;
  /** The pixels to draw it with. */
  pixels: Size;
}

/** CSS pixels a second: slow enough to be felt rather than watched. */
const SPEED = 9;
const SHORTEST_MS = 45_000;
const LONGEST_MS = 120_000;
const NEARER = 1.06;
/** More pixels than this along a side cost memory and show nothing. */
const MOST_PIXELS = 4096;
const DENSEST = 2;

export function driftOf(screen: Size, picture: Size, pixelRatio: number): Drift | null {
  if (!(screen.width > 0) || !(screen.height > 0) || !(picture.width > 0) || !(picture.height > 0)) return null;
  const fit = Math.max(screen.width / picture.width, screen.height / picture.height);
  const width = picture.width * fit;
  const height = picture.height * fit;
  const x = (width - screen.width) / 2;
  const y = (height - screen.height) / 2;
  const duration = Math.max(SHORTEST_MS, Math.min(LONGEST_MS, (2 * Math.max(x, y) / SPEED) * 1000));
  // Never drawn larger than the picture is: the page's own scaling does as well.
  const dense = Math.min(DENSEST, Math.max(1, pixelRatio)) * NEARER * fit;
  const draw = Math.min(1, dense, MOST_PIXELS / Math.max(picture.width, picture.height));
  return {
    width, height, x, y, zoom: NEARER, duration,
    pixels: { width: Math.max(1, Math.round(picture.width * draw)), height: Math.max(1, Math.round(picture.height * draw)) },
  };
}
