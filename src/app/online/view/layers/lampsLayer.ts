/**
 * The light of a lit scene on players' page (`PlayerScene.light` and `lamps`): the dark of the room and each lamp's own pool of colour in it, stopped by
 * the walls that stop it on the GM's map, laid over the floor and the tokens as Atlas lights both. The light is worked out once into two small pictures of
 * the whole map (`lampLight.ts`) and only again when a lamp or the light itself changed, so panning and zooming cost no more than laying them on, on a phone
 * too; torches do not flicker for that reason. Without light told (an unlit scene, an older GM) nothing is drawn and the map stays as it is. What players
 * see is the darkness's to say, drawn over all of it.
 */
import type { PlayerLamp, PlayerLight } from '../../scene/sceneTypes';
import { lightPicture } from '../lampLight';
import type { LayerSurface, ViewSurface } from '../ViewSurface';
import type { LayerFrame, PlayerLayer } from './layerTypes';

const NO_LAMPS: Readonly<Record<string, PlayerLamp>> = Object.freeze({});

interface Painted {
  light: PlayerLight;
  lamps: Readonly<Record<string, PlayerLamp>>;
  width: number;
  height: number;
  dim: LayerSurface | null;
  lift: LayerSurface | null;
}

export class LampsLayer implements PlayerLayer {
  private painted: Painted | null = null;
  /** How many times the light was worked out; tests read it. */
  paints = 0;

  draw(surface: ViewSurface, frame: LayerFrame): void {
    const { light, lamps = NO_LAMPS, map } = frame.scene;
    if (!light || !(map.width > 0) || !(map.height > 0)) {
      this.dispose();
      return;
    }
    const known = this.painted;
    if (!known || known.light !== light || known.lamps !== lamps || known.width !== map.width || known.height !== map.height) {
      this.dispose();
      this.paints++;
      const { width, height, dim, lift } = lightPicture(light, Object.values(lamps), map);
      const layerOf = (data: Uint8ClampedArray): LayerSurface | null => {
        const layer = surface.createLayer(width, height);
        layer?.begin(width, height, null);
        layer?.raster({ data, width, height }, 0, 0, width, height);
        return layer;
      };
      this.painted = { light, lamps, width: map.width, height: map.height, dim: layerOf(dim), lift: lift ? layerOf(lift) : null };
    }
    const { dim = null, lift = null } = this.painted ?? {};
    if (dim) surface.light(dim, lift, 0, 0, map.width, map.height);
  }

  dispose(): void {
    this.painted?.dim?.release();
    this.painted?.lift?.release();
    this.painted = null;
  }
}
