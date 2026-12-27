// online-client/pictureWeather.mts
/**
 * The weather over the picture of a place (`PlayerPicture.weather`), by the same shaders as a map's (`weatherPainter.ts`),
 * laid out as if the picture were a map of ten cells across its lower side. It draws at the device's own rate and
 * detail, stands still under reduced motion, and costs nothing while there is none.
 */
import { DriftTrack, loopTime, MapMotionClock, windVector } from '../packages/atlas-shared/src/index';
import type { BoardWeather } from '../src/app/online/scene/boardTypes';
import { deviceQuality, type WeatherQuality } from '../src/app/online/view/layers/weatherLayer';
import { isKnownWeather, velocitiesOf } from '../src/app/online/view/moreWeather';
import { prefersReducedMotion } from '../src/app/online/view/motion';
import { createWeatherPainter, WEATHER_MAX_SIDE, type WeatherPainter } from '../src/app/online/view/weatherPainter';

const CELLS = 10;

export interface PictureWeatherOptions {
  /** Where it is laid: over the pictures. */
  panel: HTMLElement;
  painter?: (canvas: () => HTMLCanvasElement, restored: () => void) => WeatherPainter | null;
  quality?: () => WeatherQuality;
}

export class PictureWeather {
  private weather: BoardWeather | null = null;
  private painter: WeatherPainter | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private quality: WeatherQuality | null = null;
  private clock = new MapMotionClock();
  private track = new DriftTrack(4);
  private readonly drifts = new Float32Array(8);
  private frame = 0;

  constructor(private readonly options: PictureWeatherOptions) {}

  show(given: BoardWeather | undefined): void {
    const weather = given && isKnownWeather(given.kind) && given.density > 0 ? given : null;
    if (JSON.stringify(weather) === JSON.stringify(this.weather)) return;
    if (weather?.kind !== this.weather?.kind) this.stop();
    this.weather = weather;
    if (weather) this.begin();
  }

  /** The table changed its size. */
  resized(): void {
    if (this.weather && prefersReducedMotion()) this.paint();
  }

  private begin(): void {
    if (!this.painter) {
      const { panel, painter = createWeatherPainter } = this.options;
      this.painter = painter(() => {
        const canvas = panel.ownerDocument.createElement('canvas');
        canvas.className = 'stage-weather';
        canvas.setAttribute('aria-hidden', 'true');
        this.canvas = canvas;
        return canvas;
      }, () => this.paint());
      if (this.painter && this.canvas) panel.append(this.canvas);
    }
    if (!this.painter) return;
    this.quality ??= (this.options.quality ?? deviceQuality)();
    const still = prefersReducedMotion();
    this.clock.setMode(still ? 'poster' : 'play');
    window.cancelAnimationFrame(this.frame);
    this.paint();
    if (!still) this.next();
  }

  private next(): void {
    this.frame = window.requestAnimationFrame((now) => {
      if (!this.weather || !this.quality) return;
      if (this.clock.tick(now, this.quality.fps, () => true)) this.paint();
      this.next();
    });
  }

  private paint(): void {
    const { weather, painter, quality } = this;
    const { clientWidth: width, clientHeight: height } = this.options.panel;
    if (!weather || !painter || !quality || !(width > 0) || !(height > 0)) return;
    const dense = Math.min(2, window.devicePixelRatio || 1) / quality.coarseness;
    const { seconds } = this.clock;
    const velocities = velocitiesOf(weather);
    this.track.at(velocities, seconds, this.drifts);
    const wind = windVector(weather.direction);
    painter.paint({
      kind: weather.kind, area: { x: 0, y: 0, width, height }, width: Math.min(WEATHER_MAX_SIDE, Math.round(width * dense)), height: Math.min(WEATHER_MAX_SIDE, Math.round(height * dense)),
      cell: Math.min(width, height) / CELLS, wind: [wind.x, wind.y], speed: weather.speed, density: weather.density,
      detail: quality.detail, drifts: this.drifts, flows: velocities, time: loopTime(seconds),
    });
  }

  private stop(): void {
    window.cancelAnimationFrame(this.frame);
    this.painter?.dispose();
    this.canvas?.remove();
    this.painter = null;
    this.canvas = null;
    this.clock = new MapMotionClock();
    this.track = new DriftTrack(4);
  }
}
