// online-client/artCanvas.mts
/** Draws someone's art into a canvas: framed art fills its round frame, as the token's does; art without a ring stands whole. */
import type { DecodedImage } from '../src/app/online/assets/AssetLoader';

/** `most`: the pixels a side at most. False where there is nothing to draw. */
export function drawArt(canvas: HTMLCanvasElement, { image, width, height }: DecodedImage, framed: boolean, most: number): boolean {
  if (!(width > 0) || !(height > 0)) return false;
  const whole = framed ? Math.min(width, height) : Math.max(width, height);
  const side = Math.min(most, whole);
  const fit = side / whole;
  canvas.width = Math.max(1, Math.round(side));
  canvas.height = Math.max(1, Math.round(side));
  const context = canvas.getContext('2d');
  if (!context) return false;
  context.imageSmoothingQuality = 'high';
  // An upright picture has its face near the top: a round frame shows that part of it.
  const spare = side - height * fit;
  context.drawImage(image, (side - width * fit) / 2, framed && spare < 0 ? spare * 0.12 : spare / 2, width * fit, height * fit);
  return true;
}
