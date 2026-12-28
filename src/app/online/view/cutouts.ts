/** The copies a dressed token is drawn from (`tokenDress.ts`): a ring in the token's colour, and art cut to a shape or to where it reaches over the ring. */
import type { SurfaceImage, SurfaceMask } from './ViewSurface';

export interface CutBox { x: number; y: number; width: number; height: number }
type Blank = () => HTMLCanvasElement;

/** The longer side of a cut picture, in pixels: sharp on a token filling a phone, and a megabyte at most. */
const CUT_SIZE = 512;
/** Copies kept per picture: colours and cuts come from the network. */
const COPIES = 12;
/** Atlas's scale of the strokes an eraser left (`ERASURE_UNITS`): the art's longer side. */
const STROKE_UNITS = 10_000;
/** Degrees over which art over the ring fades out at both ends. */
const FADE = 3;

export function sizeOf(image: CanvasImageSource): { width: number; height: number } {
  if ('videoWidth' in image) return { width: image.videoWidth, height: image.videoHeight };
  if ('naturalWidth' in image && image.naturalWidth > 0) return { width: image.naturalWidth, height: image.naturalHeight };
  const { width, height } = image as { width: number; height: number };
  return { width, height };
}

/** How large the whole picture is when its middle square is `width` by `height`. */
export function coverOf(image: CanvasImageSource, width: number, height: number): [number, number] {
  const { width: w, height: h } = sizeOf(image);
  const side = Math.min(w, h) || 1;
  return [(width * w) / side, (height * h) / side];
}

/** Draws the middle square of `image` over the rectangle. */
export function drawSquare(context: CanvasRenderingContext2D, image: CanvasImageSource, x: number, y: number, width: number, height: number): void {
  const { width: w, height: h } = sizeOf(image);
  const side = Math.min(w, h);
  if (side > 0) context.drawImage(image, (w - side) / 2, (h - side) / 2, side, side, x, y, width, height);
}

const dyedCopies = new WeakMap<object, Map<string, HTMLCanvasElement>>();

/** `copies` with room for one more. */
function keep<K, V>(copies: Map<K, V>, key: K, value: V): V {
  if (copies.size >= COPIES) {
    const oldest = copies.keys().next();
    if (!oldest.done) copies.delete(oldest.value);
  }
  copies.set(key, value);
  return value;
}

/** `image` multiplied by `color`, over its greys only where `grey`; the image itself for white. */
export function dyedCopy(image: SurfaceImage, color: string, grey: boolean, blank: Blank): SurfaceImage {
  if (color === '#ffffff') return image;
  let copies = dyedCopies.get(image);
  if (!copies) dyedCopies.set(image, copies = new Map<string, HTMLCanvasElement>());
  const key = `${color}${grey ? '|grey' : ''}`;
  const kept = copies.get(key);
  if (kept) return kept;
  const { width, height } = sizeOf(image);
  const shrink = Math.min(1, CUT_SIZE / Math.max(1, width, height));
  const canvas = blank();
  canvas.width = Math.max(1, Math.round(width * shrink));
  canvas.height = Math.max(1, Math.round(height * shrink));
  const context = canvas.getContext('2d');
  if (!context) return image;
  context.imageSmoothingQuality = 'high';
  const all = [0, 0, canvas.width, canvas.height] as const;
  context.drawImage(image, ...all);
  if (grey) {
    context.globalCompositeOperation = 'saturation';
    context.fillStyle = '#808080';
    context.fillRect(...all);
  }
  context.globalCompositeOperation = 'multiply';
  context.fillStyle = color;
  context.fillRect(...all);
  // The picture's own see-through parts stay so, as under a Pixi tint.
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(image, ...all);
  return keep(copies, key, canvas);
}

const cuts = new WeakMap<object, Map<string, HTMLCanvasElement>>();
const colorCuts = new Map<string, HTMLCanvasElement>();
const numbers = new WeakMap<object, number>();
let nextNumber = 1;
/** Each picture used as a mask by a number of its own, for the key a cut is kept under. */
function numberOf(image: object): number {
  const known = numbers.get(image);
  if (known !== undefined) return known;
  numbers.set(image, nextNumber);
  return nextNumber++;
}

/** The stretch of the ring the art reaches over, as Atlas fades it in at both ends and from the opening outwards. */
function paintArc(context: CanvasRenderingContext2D, mask: Extract<SurfaceMask, { arc: unknown }>, frame: CutBox, scale: number): void {
  const { arc, none, full } = mask;
  const { width, height } = context.canvas;
  const x = -frame.x * scale;
  const y = -frame.y * scale;
  if (arc.width < 360) {
    const from = ((arc.at - arc.width / 2 - 90) * Math.PI) / 180;
    if (typeof context.createConicGradient === 'function') {
      const sweep = context.createConicGradient(from, x, y);
      const [clear, solid] = ['rgba(0,0,0,0)', '#000000'];
      sweep.addColorStop(0, clear);
      sweep.addColorStop(FADE / 360, solid);
      sweep.addColorStop((arc.width - FADE) / 360, solid);
      sweep.addColorStop(arc.width / 360, clear);
      context.fillStyle = sweep;
      context.fillRect(0, 0, width, height);
    } else {
      // An older browser: the same stretch with hard ends.
      context.beginPath();
      context.moveTo(x, y);
      context.arc(x, y, width + height, from, from + (arc.width * Math.PI) / 180);
      context.closePath();
      context.fill();
    }
  } else context.fillRect(0, 0, width, height);
  const outwards = context.createRadialGradient(x, y, none * scale, x, y, Math.max(full, none + 1e-6) * scale);
  outwards.addColorStop(0, 'rgba(0,0,0,0)');
  outwards.addColorStop(1, '#000000');
  context.globalCompositeOperation = 'destination-in';
  context.fillStyle = outwards;
  context.fillRect(0, 0, width, height);
  if (!arc.erased) return;
  context.globalCompositeOperation = 'destination-out';
  context.strokeStyle = '#000000';
  context.lineCap = 'round';
  context.lineJoin = 'round';
  const unit = Math.max(width, height) / STROKE_UNITS;
  for (const [radius, ...points] of arc.erased) {
    if (!radius || points.length < 2) continue;
    context.beginPath();
    context.lineWidth = radius * 2 * unit;
    context.moveTo(width / 2 + points[0]! * unit, height / 2 + points[1]! * unit);
    // One point is a dab of the eraser: a line of no length draws nothing.
    if (points.length === 2) context.lineTo(width / 2 + points[0]! * unit + 0.1, height / 2 + points[1]! * unit);
    for (let i = 2; i + 1 < points.length; i += 2) context.lineTo(width / 2 + points[i]! * unit, height / 2 + points[i + 1]! * unit);
    context.stroke();
  }
}

/** What `mask` leaves of `source`, as `ViewSurface.cut` says. */
export function cutOut(source: SurfaceImage | readonly [string, string], place: CutBox, frame: CutBox, mask: SurfaceMask, options: { square?: boolean; moving?: boolean }, blank: Blank): HTMLCanvasElement | null {
  const longest = Math.max(frame.width, frame.height);
  if (!(longest > 0)) return null;
  // In shares of the frame, so that a token has one copy at every size of the map's cells.
  const share = (...lengths: number[]): string => lengths.map((n) => (n / longest).toFixed(4)).join(',');
  const colors = isColors(source) ? source : null;
  const kept = colors ? colorCuts : cuts.get(source) ?? new Map<string, HTMLCanvasElement>();
  if (!colors) cuts.set(source, kept);
  const masked = 'image' in mask ? `mask ${numberOf(mask.image)}` : 'radius' in mask ? `disc ${share(mask.radius)}` : `arc ${share(mask.none, mask.full)} ${JSON.stringify(mask.arc)}`;
  const key = `${colors ? colors.join() : ''}|${share(place.x - frame.x, place.y - frame.y, place.width, place.height, frame.x, frame.y, frame.width, frame.height)}|${options.square ? 1 : 0}|${masked}`;
  const known = kept.get(key);
  if (known && !options.moving) return known;
  const scale = CUT_SIZE / longest;
  const canvas = known ?? blank();
  canvas.width = Math.max(1, Math.round(frame.width * scale));
  canvas.height = Math.max(1, Math.round(frame.height * scale));
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  if ('image' in mask) context.drawImage(mask.image, 0, 0, canvas.width, canvas.height);
  else if ('radius' in mask) {
    context.beginPath();
    context.arc(-frame.x * scale, -frame.y * scale, Math.max(0, mask.radius * scale), 0, Math.PI * 2);
    context.fill();
  } else paintArc(context, mask, frame, scale);
  context.globalCompositeOperation = 'source-in';
  const [x, y, width, height] = [(place.x - frame.x) * scale, (place.y - frame.y) * scale, place.width * scale, place.height * scale];
  if (isColors(source)) {
    const fade = context.createLinearGradient(0, y, 0, y + height);
    fade.addColorStop(0, source[0]);
    fade.addColorStop(1, source[1]);
    context.fillStyle = fade;
    context.fillRect(x, y, width, height);
  } else {
    if (options.square) drawSquare(context, source, x, y, width, height);
    else context.drawImage(source, x, y, width, height);
  }
  return known ?? keep(kept, key, canvas);
}

const isColors = (source: SurfaceImage | readonly [string, string]): source is readonly [string, string] => Array.isArray(source);
