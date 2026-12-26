// online-client/heroRow.mts
/**
 * The heroes' portraits along the foot of a picture (`PictureView`): each token's art in its ring, its bars as its token
 * shows them on the map, its name, greyed under a skull when it is down, and jolting when it is hit. The player's own
 * wears the gold of their token, and opens their sheet.
 */
import type { DecodedImage } from '../src/app/online/assets/AssetLoader';
import type { PlayerPortrait } from '../src/app/online/scene/sceneTypes';
import { prefersReducedMotion } from '../src/app/online/view/motion';
import { JOLT_MS } from '../src/app/online/view/layers/hitJolts';
import { pictureOf, SKULL_PATHS } from './initiativeView.mts';

export interface HeroRowOptions {
  list: HTMLElement;
  images(assetId: string): DecodedImage | null;
  onOwn(): void;
}

interface Portrait { item: HTMLElement; face: HTMLElement; art: HTMLImageElement; bars: HTMLElement; name: HTMLElement; hits: number }

/** The side-to-side shake of a portrait that is hit: the token's own on the map, in CSS. */
const JOLT: Keyframe[] = [0, -1, 0.75, -0.5, 0.28, -0.12, 0].map((share) => ({ transform: `translateX(${share * 9}%)` }));

const SVG_NS = 'http://www.w3.org/2000/svg';

function skull(doc: Document): SVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'hero-skull');
  svg.setAttribute('aria-hidden', 'true');
  for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(name, value);
  for (const d of SKULL_PATHS) {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  for (const cx of ['9', '15']) {
    const eye = doc.createElementNS(SVG_NS, 'circle');
    for (const [name, value] of Object.entries({ cx, cy: '12', r: '1' })) eye.setAttribute(name, value);
    svg.append(eye);
  }
  return svg;
}

export class HeroRow {
  private readonly portraits = new Map<string, Portrait>();
  private own: ReadonlySet<string> = new Set();
  private drawn = '';

  constructor(private readonly options: HeroRowOptions) {}

  setOwn(tokenIds: readonly string[]): void {
    this.own = new Set(tokenIds);
  }

  /** `force` draws them again though nothing is new: their art may have come. */
  update(heroes: readonly PlayerPortrait[], force = false): void {
    const key = JSON.stringify(heroes.map((hero) => [hero, this.own.has(hero.id)]));
    if (key === this.drawn && !force) return;
    this.drawn = key;
    for (const [id, portrait] of this.portraits) {
      if (heroes.some((hero) => hero.id === id)) continue;
      portrait.item.remove();
      this.portraits.delete(id);
    }
    const { list } = this.options;
    heroes.forEach((hero, index) => {
      const { id } = hero;
      let portrait = this.portraits.get(id);
      if (portrait && (portrait.face.tagName === 'BUTTON') !== this.own.has(id)) {
        portrait.item.remove();
        portrait = undefined;
      }
      if (!portrait) this.portraits.set(id, portrait = this.make(this.own.has(id), hero.hits ?? 0));
      this.draw(portrait, hero);
      // Moved only when its place changed: a button that is moved loses the keyboard's focus.
      if (list.children[index] !== portrait.item) list.insertBefore(portrait.item, list.children[index] ?? null);
    });
  }

  clear(): void {
    this.portraits.clear();
    this.options.list.replaceChildren();
    this.drawn = '';
  }

  private make(own: boolean, hits: number): Portrait {
    const doc = this.options.list.ownerDocument;
    const item = doc.createElement('li');
    item.className = own ? 'hero is-own' : 'hero';
    const face = doc.createElement(own ? 'button' : 'span');
    face.className = 'hero-face';
    if (own) {
      face.setAttribute('type', 'button');
      face.addEventListener('click', () => this.options.onOwn());
    }
    const art = doc.createElement('img');
    art.alt = '';
    art.draggable = false;
    face.append(art, skull(doc));
    const bars = doc.createElement('span');
    bars.className = 'hero-bars';
    bars.setAttribute('aria-hidden', 'true');
    const name = doc.createElement('span');
    name.className = 'hero-name';
    item.append(face, bars, name);
    return { item, face, art, bars, name, hits };
  }

  private draw(portrait: Portrait, hero: PlayerPortrait): void {
    const { item, face, art, bars, name } = portrait;
    const image = hero.image === null ? null : this.options.images(hero.image);
    const url = image ? pictureOf(image, item.ownerDocument) : null;
    if (url && art.getAttribute('src') !== url) art.src = url;
    art.hidden = !url;
    item.classList.toggle('is-down', hero.downed);
    face.style.setProperty('--ring', hero.ring ?? 'transparent');
    if (face.tagName === 'BUTTON') face.setAttribute('aria-label', `${hero.name || 'Your hero'}: open your sheet`);
    name.textContent = hero.name;
    name.hidden = !hero.name;
    // Only what the token itself shows as a bar on the map: a number shown alone has no share to draw.
    const shown = hero.resources.filter((bar) => bar.bar !== false && bar.fixed !== true).slice(0, 2);
    while (bars.children.length > shown.length) bars.lastElementChild?.remove();
    shown.forEach((bar, index) => {
      const element = (bars.children[index] ?? bars.appendChild(item.ownerDocument.createElement('i'))) as HTMLElement;
      element.style.setProperty('--share', String(bar.share));
      element.style.setProperty('--color', bar.color);
    });
    const hits = hero.hits ?? 0;
    if (hits > portrait.hits && !prefersReducedMotion() && typeof face.animate === 'function') face.animate(JOLT, { duration: JOLT_MS, easing: 'linear' });
    portrait.hits = hits;
  }
}
