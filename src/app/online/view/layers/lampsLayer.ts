/**
 * The light of a lit scene on players' page (`PlayerScene.light` and `lamps`): the dark of the room and each lamp's own pool of colour in it, stopped by
 * the walls that stop it on the GM's map, laid over the floor and the tokens as Atlas lights both. The light is worked out once into two small pictures of
 * the whole map (`lampLight.ts`) and only again when a lamp or the light itself changed, so panning and zooming cost no more than laying them on, on a phone
 * too; torches do not flicker for that reason. Without light told (an unlit scene, an older GM) nothing is drawn and the map stays as it is. What players
 * see is the darkness's to say, drawn over all of it. Where the party only remembers the floor (`PlayerLight.past`), no lamp shows: it lies there dim and
 * greyed. That part changes with every step of a token, so it is only painted over copies of the pictures, and the light is not worked out again.
 *
 * The floor itself is painted as Atlas's picture shows it, its deep colours too, where the page has a graphics card to do it on (`floorPainter.ts`); the
 * map layer asks for it (`floor`) and draws it for the map image. Elsewhere, and on an animated map, the pictures are laid over the plain map, near enough.
 */
import type { PlayerLamp, PlayerLight, PlayerMap, ScenePoint } from '../../scene/sceneTypes';
import type { FloorPaint, FloorPainter, PaintedFloor } from '../floorPainter';
import { LEAST_BEYOND, lightPicture, rememberedLook } from '../lampLight';
import type { LayerSurface, LightLayers, ShapeStyle, SurfaceImage, ViewSurface } from '../ViewSurface';
import type { LayerFrame, PlayerLayer } from './layerTypes';

const NO_LAMPS: Readonly<Record<string, PlayerLamp>> = Object.freeze({});

type Pictures = { [name in keyof LightLayers]: LayerSurface | null };

interface Painted {
  light: PlayerLight;
  /** What of `light` the pictures are worked out from. */
  key: string;
  lamps: Readonly<Record<string, PlayerLamp>>;
  width: number;
  height: number;
  base: Pictures;
  /** The light the pictures were made of, for the painter of the floor. */
  sums: FloorPaint['light'];
  /** The pictures with what is only remembered laid over them; null while nothing is. */
  past: Pictures | null;
  /** White where the floor is only remembered; null where the party keeps no memory. */
  mask: LayerSurface | null;
  /** The floor as it was last painted, and of which map image; null until it is, and again when the light or the memory is another. */
  floor: (PaintedFloor & { image: SurfaceImage; matrix: PlayerMap['matrix'] }) | null;
}

const NAMES = ['dim', 'lift', 'wash'] as const;
const release = (pictures: Pictures | null | undefined): void => NAMES.forEach((name) => pictures?.[name]?.release());
const keyOf = ({ ambient, zones, beyond, past }: PlayerLight): string => JSON.stringify([ambient, zones ?? [], beyond === true, past !== undefined]);
const UNTURNED = [1, 0, 0, 1, 0, 0] as const;

export interface LampsLayerOptions {
  /** Makes the painter of the floor; null where there is none, and the light is then laid over the plain map. */
  painter?: () => FloorPainter | null;
}

export class LampsLayer implements PlayerLayer {
  private painted: Painted | null = null;
  private painter: FloorPainter | null | undefined;
  /** What this frame is lit by where its floor was painted lit; null where the light's pictures do it. */
  private over: PaintedFloor | null = null;
  /** How many times the light was worked out; tests read it. */
  paints = 0;

  constructor(private readonly options: LampsLayerOptions = {}) {}

  /** `image`, the map's, as this light shows it, for the map layer to draw in its place; null where it draws the image itself. */
  floor(surface: ViewSurface, frame: LayerFrame, image: SurfaceImage | null): SurfaceImage | null {
    this.over = null;
    const known = image ? this.known(surface, frame) : null;
    if (!image || !known) return null;
    const { matrix } = frame.scene.map;
    if (known.floor?.image !== image || known.floor.matrix !== matrix) {
      const past = known.mask?.picture ?? null;
      if (known.mask && !past) return null;
      if (this.painter === undefined) this.painter = this.options.painter?.() ?? null;
      const [a, b, c, d, e, f] = matrix ?? [known.width, 0, 0, known.height, 0, 0];
      const shares = matrix ? [a / known.width, b / known.height, c / known.width, d / known.height, e / known.width, f / known.height] as const : UNTURNED;
      const painted = this.painter?.paint({ image, matrix: shares, light: known.sums, past, beyond: known.light.beyond ? LEAST_BEYOND : 0 }) ?? null;
      known.floor = painted && { ...painted, image, matrix };
    }
    this.over = known.floor;
    return known.floor?.floor ?? null;
  }

  draw(surface: ViewSurface, frame: LayerFrame): void {
    const known = this.known(surface, frame);
    if (known && this.over) {
      surface.shade(this.over, 0, 0, known.width, known.height);
      return;
    }
    const { dim, lift, wash } = known?.past ?? known?.base ?? { dim: null, lift: null, wash: null };
    if (known && dim) surface.light({ dim, lift, wash }, 0, 0, known.width, known.height);
  }

  dispose(): void {
    this.forget();
    this.painter?.dispose();
    this.painter = undefined;
  }

  private forget(): void {
    release(this.painted?.base);
    release(this.painted?.past);
    this.painted?.mask?.release();
    this.painted = null;
  }

  /** The pictures of the frame's light, worked out anew where it changed; null (and nothing kept) where the scene tells none. */
  private known(surface: ViewSurface, { scene: { light, lamps = NO_LAMPS, map } }: LayerFrame): Painted | null {
    if (!light || !(map.width > 0) || !(map.height > 0)) {
      this.dispose();
      return null;
    }
    const known = this.painted;
    if (!known || known.lamps !== lamps || known.width !== map.width || known.height !== map.height || (known.light !== light && known.key !== keyOf(light))) {
      this.forget();
      const made: Painted = { light, key: keyOf(light), lamps, width: map.width, height: map.height, ...this.paint(surface, light, lamps, map), past: null, mask: null, floor: null };
      remember(surface, light, made);
      this.painted = made;
      return made;
    }
    if (known.light !== light) {
      if (!sameOutline(known.light.past, light.past)) remember(surface, light, known);
      known.light = light;
    }
    return known;
  }

  private paint(surface: ViewSurface, light: PlayerLight, lamps: Readonly<Record<string, PlayerLamp>>, map: { width: number; height: number }): Pick<Painted, 'base' | 'sums'> {
    this.paints++;
    const { width, height, dim, lift, wash, light: data, ambient, ambients } = lightPicture(light, Object.values(lamps), map);
    const layerOf = (pixels: Uint8ClampedArray | null): LayerSurface | null => {
      const layer = pixels ? surface.createLayer(width, height) : null;
      layer?.begin(width, height, null);
      if (pixels) layer?.raster({ data: pixels, width, height }, 0, 0, width, height);
      return layer;
    };
    return { base: { dim: layerOf(dim), lift: layerOf(lift), wash: layerOf(wash) }, sums: { data, width, height, ambient, ambients, stamp: data } };
  }
}

const sameOutline = (a: readonly number[] | undefined, b: readonly number[] | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((value, at) => value === b[at]));

/** Copies of the light's pictures with what is only remembered filled in, and its mask, on the layers of the last ones. */
function remember(surface: ViewSurface, { past }: PlayerLight, painted: Painted): void {
  painted.floor = null;
  const { base, width } = painted;
  if (!past || !base.dim) return;
  const { width: across, height: down } = base.dim;
  const ring: ScenePoint[] = [];
  for (let at = 0; at + 1 < past.length; at += 2) ring.push({ x: past[at]!, y: past[at + 1]! });
  const fill = (layer: LayerSurface, style: ShapeStyle): void => { if (ring.length > 2) layer.paths([ring], true, style); };
  const mask = painted.mask ?? surface.createLayer(across, down);
  if (mask) {
    mask.begin(across, down, '#000000');
    mask.setCamera(across / width, 0, 0);
    fill(mask, { fill: '#ffffff' });
  }
  painted.mask = mask;
  const last = painted.past;
  if (ring.length < 3) {
    release(last);
    painted.past = null;
    return;
  }
  const look = rememberedLook();
  const over = (name: (typeof NAMES)[number]): LayerSurface | null => {
    if (name === 'lift' && !base.lift) return null;
    const layer = last?.[name] ?? surface.createLayer(across, down);
    if (!layer) return null;
    layer.begin(across, down, null);
    const under = base[name];
    if (under) layer.drawLayer(under, 0, 0, across, down);
    layer.setCamera(across / width, 0, 0);
    // The grey is see-through: nothing of the one beneath may show.
    if (name === 'wash') fill(layer, { fill: '#000000', erase: true });
    fill(layer, { fill: look[name] });
    return layer;
  };
  painted.past = { dim: over('dim'), lift: over('lift'), wash: over('wash') };
}
