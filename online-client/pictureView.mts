// online-client/pictureView.mts
/**
 * The picture of a place the GM lays over the map (`PlayerScene.stage.picture`): it fills the table under the page's own
 * controls, drifts slowly, says the place's name as it comes up, may have weather over it, and has the heroes' portraits
 * along its foot with whoever they meet over them. The next picture fades in over the last. The map stays where it is underneath, with everybody's sheet; while it is covered it
 * is not drawn. Text only, never markup: everything comes from the GM.
 */
import type { DecodedImage } from '../src/app/online/assets/AssetLoader';
import type { PlayerScene } from '../src/app/online/scene/sceneTypes';
import { driftOf } from '../src/app/online/page/pictureDrift';
import { prefersReducedMotion } from '../src/app/online/view/motion';
import { HeroRow } from './heroRow.mts';
import { PeopleRow } from './peopleRow.mts';
import { PictureWeather, type PictureWeatherOptions } from './pictureWeather.mts';

export interface PictureViewOptions {
  /** Where the pictures stand: over the map, under everything else. */
  panel: HTMLElement;
  title: HTMLElement;
  heroes: HTMLElement;
  /** Whoever they meet. */
  people: HTMLElement;
  /** A decoded image by asset id, or null while it has not arrived. */
  images(assetId: string): DecodedImage | null;
  /** The map is covered, or free again. */
  onCover(covered: boolean): void;
  /** The player pressed their own hero's portrait. */
  onOwnHero(): void;
  /** Tests give their own. */
  weather?: Omit<PictureWeatherOptions, 'panel'>;
}

export const PICTURE_FADE_MS = 900;
const TITLE_MS = 6_000;

interface Shown { element: HTMLCanvasElement; image: DecodedImage; drift: Animation | null }

export class PictureView {
  private key: string | null = null;
  private shown: Shown | null = null;
  private title = '';
  private leaving: number | undefined;
  private titleTimer: number | undefined;
  private scene: PlayerScene | null = null;
  private covered = false;
  private readonly heroes: HeroRow;
  private readonly people: PeopleRow;
  private readonly weather: PictureWeather;
  private readonly resizes: ResizeObserver | null;

  constructor(private readonly options: PictureViewOptions) {
    options.panel.hidden = true;
    options.title.hidden = true;
    this.heroes = new HeroRow({ list: options.heroes, images: (id) => options.images(id), onOwn: () => options.onOwnHero() });
    this.people = new PeopleRow({ list: options.people, images: (id) => options.images(id) });
    this.weather = new PictureWeather({ panel: options.panel, ...options.weather });
    this.resizes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.resized()) : null;
    this.resizes?.observe(options.panel);
  }

  /** The scene shown now; null while there is none. */
  update(scene: PlayerScene | null): void {
    this.scene = scene;
    const picture = scene?.stage?.picture ?? null;
    if (!scene || !picture) {
      this.leave();
      return;
    }
    const key = `${picture.asset ?? ''}\u0000${picture.title}`;
    const image = picture.asset === null ? null : this.options.images(picture.asset);
    // What was there (the map, the last picture) stays until the new picture has come.
    if (key !== this.key && image) {
      this.key = key;
      this.title = picture.title;
      this.enter(image);
    }
    if (!this.shown) return;
    this.heroes.update(picture.heroes);
    this.people.update(picture.people ?? []);
    this.weather.show(picture.weather);
  }

  /** Images arrived. */
  refresh(): void {
    if (this.scene?.stage?.picture) this.update(this.scene);
    if (this.shown && this.scene?.stage?.picture) this.heroes.update(this.scene.stage.picture.heroes, true);
  }

  setOwn(tokenIds: readonly string[]): void {
    this.heroes.setOwn(tokenIds);
    if (this.shown && this.scene?.stage?.picture) this.heroes.update(this.scene.stage.picture.heroes);
  }

  private enter(image: DecodedImage): void {
    const { panel, heroes, people } = this.options;
    window.clearTimeout(this.leaving);
    const first = this.shown === null;
    for (const part of [panel, heroes, people]) {
      part.hidden = false;
      part.classList.remove('is-leaving');
    }
    const element = panel.ownerDocument.createElement('canvas');
    element.className = 'stage-picture';
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', this.title || 'A picture of the place');
    // Under the weather, where there is some, and over the picture before it.
    panel.insertBefore(element, panel.querySelector('.stage-weather'));
    const shown: Shown = { element, image, drift: null };
    this.shown = shown;
    this.lay(shown, null);
    if (first) this.cover(true);
    this.sayTitle();
    window.setTimeout(() => {
      // The pictures before it are hidden behind it now.
      if (this.shown !== shown) return;
      for (const other of [...panel.querySelectorAll('.stage-picture')]) if (other !== element) other.remove();
    }, PICTURE_FADE_MS + 100);
  }

  private leave(): void {
    if (this.key === null && !this.shown) return;
    const { panel, heroes, people, title } = this.options;
    this.key = null;
    this.shown = null;
    window.clearTimeout(this.titleTimer);
    title.hidden = true;
    // The map is drawn again before the picture has gone.
    this.cover(false);
    const parts = [panel, heroes, people];
    for (const part of parts) part.classList.add('is-leaving');
    window.clearTimeout(this.leaving);
    this.leaving = window.setTimeout(() => {
      for (const part of parts) part.hidden = true;
      this.weather.show(undefined);
      panel.replaceChildren();
      this.heroes.clear();
      this.people.clear();
    }, PICTURE_FADE_MS);
  }

  private cover(covered: boolean): void {
    if (covered === this.covered) return;
    this.covered = covered;
    this.options.onCover(covered);
  }

  /** Draws the picture at the size of the table and sets it drifting, from `at` milliseconds into its way. */
  private lay(shown: Shown, at: number | null): void {
    const { panel } = this.options;
    const { element, image } = shown;
    const drift = driftOf({ width: panel.clientWidth, height: panel.clientHeight }, image, window.devicePixelRatio || 1);
    if (!drift) return;
    if (element.width !== drift.pixels.width || element.height !== drift.pixels.height) {
      element.width = drift.pixels.width;
      element.height = drift.pixels.height;
      const context = element.getContext('2d');
      if (context) {
        context.imageSmoothingQuality = 'high';
        context.drawImage(image.image, 0, 0, element.width, element.height);
      }
    }
    element.style.width = `${drift.width}px`;
    element.style.height = `${drift.height}px`;
    shown.drift?.cancel();
    shown.drift = null;
    if (prefersReducedMotion() || typeof element.animate !== 'function') return;
    const place = (side: number, scale: number): string => `translate(-50%, -50%) translate3d(${side * drift.x}px, ${side * drift.y}px, 0) scale(${scale})`;
    shown.drift = element.animate([{ transform: place(1, 1) }, { transform: place(-1, drift.zoom) }], {
      duration: drift.duration, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out',
    });
    // It begins in the middle of its way: the middle of the picture is what it is about.
    shown.drift.currentTime = at ?? drift.duration / 2;
  }

  private resized(): void {
    this.weather.resized();
    const { shown } = this;
    if (shown) this.lay(shown, typeof shown.drift?.currentTime === 'number' ? shown.drift.currentTime : null);
  }

  private sayTitle(): void {
    const { title } = this.options;
    window.clearTimeout(this.titleTimer);
    title.hidden = true;
    title.textContent = this.title;
    if (!this.title) return;
    // Shown afresh, so its way in plays again.
    void title.offsetWidth;
    title.hidden = false;
    this.titleTimer = window.setTimeout(() => { title.hidden = true; }, TITLE_MS);
  }
}
