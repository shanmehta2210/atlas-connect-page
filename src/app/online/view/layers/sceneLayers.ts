/**
 * The player view's layers, one per Atlas layer in `SCENE_LAYER_ORDER`: a layer added
 * to Atlas's list fails the build here until the player view has one.
 */
import type { SceneLayer } from '@atlas-vtt/shared/draw';
import { createDrawingsLayer } from './drawingsLayer';
import { FogLayer } from './fogLayer';
import { createGridLayer } from './gridLayer';
import { LampsLayer } from './lampsLayer';
import type { PlayerLayer } from './layerTypes';
import { createFloorPainter } from '../floorPainter';
import type { MiniLayer } from '../minis/miniLayer';
import { createMapLayer } from './mapLayer';
import { createTextsLayer } from './textsLayer';
import { createTokensLayer } from './tokensLayer';

/** A canvas of the page's document. */
function canvasIn(doc: { createElement(tag: 'canvas'): HTMLCanvasElement }): HTMLCanvasElement {
  return doc.createElement('canvas');
}

/** `minis`: the 3D minis on tokens (`minis/miniLayer.ts`); without it none is drawn. `fonts`: how many fonts of the texts have arrived. */
export function createSceneLayers(options: { minis?: MiniLayer; fonts?: () => number } = {}): Record<SceneLayer, PlayerLayer> {
  const light = new LampsLayer({ painter: () => (typeof document === 'undefined' ? null : createFloorPainter(() => canvasIn(document))) });
  return {
    map: createMapLayer(light),
    grid: createGridLayer(),
    tokens: createTokensLayer({ light, ...(options.minis ? { minis: options.minis } : {}) }),
    texts: createTextsLayer(options.fonts ? { fonts: options.fonts } : {}),
    drawings: createDrawingsLayer(),
    fog: new FogLayer(),
  };
}
