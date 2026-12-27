// online-client/entranceView.mts
/**
 * Someone's entrance (`PlayerScene.stage.entrance`): the table darkens, their art comes up large in its ring, their name
 * and a line under it, and a few seconds later the table is back. It plays once for each time the GM asks for it; a tap
 * or Escape ends it for this player. It waits a moment for art that is still on its way, and where music begins with it
 * until that has had its time to arrive (`after`). Text only, never markup.
 */
import type { DecodedImage } from '../src/app/online/assets/AssetLoader';
import type { PlayerEntrance } from '../src/app/online/scene/sceneTypes';
import { drawArt } from './artCanvas.mts';

export interface EntranceViewOptions {
  panel: HTMLElement;
  art: HTMLCanvasElement;
  name: HTMLElement;
  line: HTMLElement;
  images(assetId: string): DecodedImage | null;
}

export const ENTRANCE_MS = 6_000;
export const ENTRANCE_LEAVE_MS = 600;
/** How long the art may be on its way before the entrance begins without it. */
export const ENTRANCE_WAIT_MS = 3_000;
/** The art is drawn with this many pixels a side at most; it stands at half the screen's lower side. */
const ART_PIXELS = 960;

export class EntranceView {
  private known: number | null = null;
  private asked: PlayerEntrance | null = null;
  /** Its time has not come yet: the music that begins with it is still on its way. */
  private early = false;
  private playing = false;
  private drawn: DecodedImage | null = null;
  private waiting: number | undefined;
  private held: number | undefined;
  private ending: number | undefined;
  private leaving: number | undefined;

  constructor(private readonly options: EntranceViewOptions) {
    const { panel } = options;
    panel.hidden = true;
    panel.addEventListener('click', () => this.leave());
    // Before the panels' own Escape: the first press ends the entrance, the next closes what is under it.
    panel.ownerDocument.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.playing) return;
      event.stopImmediatePropagation();
      this.leave();
    }, { capture: true });
  }

  update(entrance: PlayerEntrance | null | undefined): void {
    if (!entrance) {
      // Taken back before it began; one that plays ends by itself.
      if (!this.playing) this.forget();
      return;
    }
    if (entrance.id !== this.known) {
      this.known = entrance.id;
      this.forget();
      this.asked = entrance;
      const { after = 0 } = entrance;
      this.early = after > 0;
      if (this.early) {
        this.held = window.setTimeout(() => {
          this.early = false;
          this.refresh();
        }, after);
      }
      this.waiting = window.setTimeout(() => this.play(), after + ENTRANCE_WAIT_MS);
    } else if (this.asked) this.asked = entrance;
    this.refresh();
  }

  /** Images arrived. */
  refresh(): void {
    const { asked } = this;
    if (!asked || this.early) return;
    const image = asked.asset === null ? null : this.options.images(asked.asset);
    if (!image) return;
    if (!this.playing) this.play();
    if (this.drawn !== image) this.draw(image, asked.ring !== null);
  }

  private play(): void {
    const { asked } = this;
    if (!asked) return;
    const { panel, art, name, line } = this.options;
    window.clearTimeout(this.waiting);
    window.clearTimeout(this.ending);
    window.clearTimeout(this.leaving);
    this.drawn = null;
    art.hidden = true;
    art.classList.toggle('is-framed', asked.ring !== null);
    panel.style.setProperty('--ring', asked.ring ?? '#8a8f98');
    name.textContent = asked.name;
    name.hidden = !asked.name;
    line.textContent = asked.line;
    line.hidden = !asked.line;
    panel.classList.remove('is-leaving');
    // Hidden and shown, so its way in plays again right after another.
    panel.hidden = true;
    void panel.offsetWidth;
    panel.hidden = false;
    this.playing = true;
    this.ending = window.setTimeout(() => this.leave(), ENTRANCE_MS);
  }

  private leave(): void {
    if (!this.playing) return;
    const { panel } = this.options;
    window.clearTimeout(this.ending);
    this.playing = false;
    this.asked = null;
    panel.classList.add('is-leaving');
    this.leaving = window.setTimeout(() => { panel.hidden = true; }, ENTRANCE_LEAVE_MS);
  }

  private forget(): void {
    window.clearTimeout(this.waiting);
    window.clearTimeout(this.held);
    this.early = false;
    this.asked = null;
  }

  /** Framed art fills its circle, as the token's does; art without a ring stands whole. */
  private draw(image: DecodedImage, framed: boolean): void {
    const { art } = this.options;
    this.drawn = image;
    if (image.width > 0 && image.height > 0) art.hidden = false;
    drawArt(art, image, framed, ART_PIXELS);
  }
}
