// online-client/fateView.mts
/**
 * A hero's death move, on every player's screen at once (`PlayerScene.stage.fate`): the table goes dark around the
 * hero's art, and for a move with dice they tumble in plain sight, the Hope Die settling first and the Fear Die after a
 * breath, before one word says which it is. No more is written: what it means is the table's to tell. It plays once for
 * each move, ends by itself, and a tap ends it once the outcome stands there. Under reduced motion the dice simply show.
 */
import type { DecodedImage } from '../src/app/online/assets/AssetLoader';
import type { PlayerFate } from '../src/app/online/scene/sceneTypes';
import { deathMoveName } from '../packages/atlas-host/src/sheets/deathMoves';
import { fateSays, outcomeOf } from '../src/app/online/page/fate';
import { prefersReducedMotion } from '../src/app/online/view/motion';
import { drawArt } from './artCanvas.mts';

export interface FateViewOptions {
  panel: HTMLElement;
  images(assetId: string): DecodedImage | null;
  /** It is over: what waited for it can come. */
  onOver?(): void;
}

/** When, from the start: the Hope Die lies, the Fear Die lies, it is said what they mean, and it is over. */
export const FATE_TIMES = { hope: 3_200, fear: 5_200, said: 6_200, over: 10_500 } as const;
const SAID_WITHOUT_DICE = 1_600;
const OVER_WITHOUT_DICE = 8_000;
const LEAVE_MS = 700;
const ART_PIXELS = 640;
const TUMBLE_MS = 85;
const SVG_NS = 'http://www.w3.org/2000/svg';

interface Die { of: 'hope' | 'fear'; element: HTMLElement; face: HTMLElement; value: number; lies: boolean }

export class FateView {
  private known: number | null = null;
  private fate: PlayerFate | null = null;
  private art: HTMLCanvasElement | null = null;
  private name: HTMLElement | null = null;
  private drawn: DecodedImage | null = null;
  private said = false;
  private readonly timers = new Set<number>();
  private tumbling: number | undefined;

  constructor(private readonly options: FateViewOptions) {
    const { panel } = options;
    panel.hidden = true;
    panel.addEventListener('click', () => { if (this.said) this.leave(); });
    panel.ownerDocument.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.fate) return;
      event.stopImmediatePropagation();
      if (this.said) this.leave();
    }, { capture: true });
  }

  get playing(): boolean {
    return this.fate !== null;
  }

  update(fate: PlayerFate | undefined): void {
    if (!fate || fate.id === this.known) return;
    this.known = fate.id;
    this.play(fate);
  }

  /** Images arrived. */
  refresh(): void {
    const { fate, art } = this;
    if (!fate || !art) return;
    const image = fate.image === null ? null : this.options.images(fate.image);
    if (!image || image === this.drawn) return;
    this.drawn = image;
    art.hidden = !drawArt(art, image, fate.ring !== null, ART_PIXELS);
    if (this.name) this.name.hidden = !art.hidden;
  }

  private play(fate: PlayerFate): void {
    const { panel } = this.options;
    this.stopTimers();
    this.fate = fate;
    this.drawn = null;
    this.said = false;
    const doc = panel.ownerDocument;
    const el = (tag: 'p' | 'div', className: string, text = ''): HTMLElement => {
      const element = doc.createElement(tag);
      element.className = className;
      element.textContent = text;
      return element;
    };
    const art = doc.createElement('canvas');
    art.className = `fate-art${fate.ring === null ? '' : ' is-framed'}`;
    art.setAttribute('aria-hidden', 'true');
    art.hidden = true;
    this.art = art;
    // Whose it is shows in their art; a hero without any is named.
    const name = el('p', 'fate-name', fate.name);
    name.hidden = fate.image !== null;
    this.name = name;
    const dice: Die[] = [];
    const row = el('div', 'fate-dice');
    for (const [of, value] of [['hope', fate.hope], ['fear', fate.fear]] as const) {
      if (value === undefined) continue;
      const element = el('div', `fate-die is-${of}`);
      element.append(pentagon(doc));
      const face = el('p', 'fate-face', '');
      element.append(face);
      element.setAttribute('role', 'img');
      row.append(element);
      dice.push({ of, element, face, value, lies: false });
    }
    const verdict = el('p', 'fate-says');
    verdict.setAttribute('role', 'status');
    const says = fateSays(fate);
    panel.className = `fate is-${fate.move}`;
    panel.style.setProperty('--ring', fate.ring ?? '#8a8f98');
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', [fate.name, deathMoveName(fate.move)].filter(Boolean).join(': '));
    panel.replaceChildren(art, name, ...(dice.length > 0 ? [row] : []), ...(says ? [verdict] : []));
    // Hidden and shown, so its way in plays again right after another.
    panel.hidden = true;
    void panel.offsetWidth;
    panel.hidden = false;
    this.refresh();
    const still = prefersReducedMotion();
    const settle = (die: Die | undefined): void => {
      if (!die) return;
      die.lies = true;
      die.face.textContent = String(die.value);
      die.element.classList.add('lies');
      die.element.setAttribute('aria-label', `${die.of === 'hope' ? 'Hope' : 'Fear'} ${die.value}`);
    };
    const say = (): void => {
      this.said = true;
      // Not there before its time, for a screen reader either.
      verdict.textContent = says;
      panel.classList.add('is-said', `is-${outcomeOf(fate)}`);
    };
    if (dice.length === 0) {
      this.after(SAID_WITHOUT_DICE, say);
      this.after(OVER_WITHOUT_DICE, () => this.leave());
      return;
    }
    if (!still) {
      let turn = 0;
      this.tumbling = window.setInterval(() => {
        turn += 1;
        for (const [index, die] of dice.entries()) if (!die.lies) die.face.textContent = String(1 + ((turn * 5 + index * 7 + Math.floor(Math.random() * 3)) % 12));
      }, TUMBLE_MS);
    }
    this.after(FATE_TIMES.hope, () => settle(dice[0]));
    // One die alone is told of as soon as it lies.
    const early = dice.length > 1 ? 0 : FATE_TIMES.fear - FATE_TIMES.hope;
    this.after(FATE_TIMES.fear - early, () => {
      settle(dice[1]);
      window.clearInterval(this.tumbling);
    });
    this.after(FATE_TIMES.said - early, say);
    this.after(FATE_TIMES.over - early, () => this.leave());
  }

  private leave(): void {
    if (!this.fate) return;
    const { panel } = this.options;
    this.stopTimers();
    this.fate = null;
    panel.classList.add('is-leaving');
    this.options.onOver?.();
    this.after(LEAVE_MS, () => {
      panel.hidden = true;
      panel.replaceChildren();
      this.art = null;
      this.name = null;
    });
  }

  private after(ms: number, run: () => void): void {
    const timer = window.setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
  }

  private stopTimers(): void {
    window.clearInterval(this.tumbling);
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers.clear();
  }
}

/** A d12 as it lies: the face up, and the edges that run from it. */
function pentagon(doc: Document): SVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');
  const at = (radius: number, turn: number): [number, number] => {
    const angle = ((turn * 36 - 90) * Math.PI) / 180;
    return [50 + radius * Math.cos(angle), 50 + radius * Math.sin(angle)];
  };
  const points = (list: Array<[number, number]>): string => list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const outline = doc.createElementNS(SVG_NS, 'polygon');
  outline.setAttribute('class', 'fate-body');
  outline.setAttribute('points', points(Array.from({ length: 10 }, (_, turn) => at(48, turn))));
  const face = doc.createElementNS(SVG_NS, 'polygon');
  face.setAttribute('class', 'fate-top');
  face.setAttribute('points', points([0, 2, 4, 6, 8].map((turn) => at(30, turn))));
  svg.append(outline, face);
  for (const turn of [0, 2, 4, 6, 8]) {
    const edge = doc.createElementNS(SVG_NS, 'line');
    const [[x1, y1], [x2, y2]] = [at(30, turn), at(48, turn)];
    for (const [name, value] of Object.entries({ x1, y1, x2, y2 })) edge.setAttribute(name, value.toFixed(1));
    edge.setAttribute('class', 'fate-edge');
    svg.append(edge);
  }
  return svg;
}
