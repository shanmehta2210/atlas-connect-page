// online-client/countersView.mts
/**
 * The GM's counters, progress clocks and timers, always in sight at the top of the table and only to look at. Daggerheart's
 * Fear stands first: a row of its tokens, lit as far as the GM has stocked it up. The others are small dials beside or
 * below it, each with its name and count.
 */
import { countText, isFearCounter, mostOf, nameOf } from '../src/app/online/page/counters';
import type { PlayerWidget } from '../src/app/online/scene/sceneTypes';
import { WIDGET_ICON_PATHS, type WidgetIcon } from '../src/app/types/widgetIcons';
import { widgetIconName } from '../src/app/types/widgetIconNames';

const SVG = 'http://www.w3.org/2000/svg';
/** Atlas's widget icons are drawn in a 512 box; Fear's tokens stand a little apart. */
const ICON = 512;
const TOKEN_STEP = 580;
/** A longer row of tokens would only be dots: such a counter shows as a dial. */
const MOST_TOKENS = 16;
/** A dial's box, its ring, and how many wedges can still be told apart. */
const DIAL = 32;
const RING = 14;
const MOST_WEDGES = 16;

interface Item {
  /** Everything but the count: a widget changed in more than that is drawn anew. */
  readonly shape: string;
  readonly element: HTMLElement;
  value: number;
  show(widget: PlayerWidget, before: number | null): void;
}

function shape(name: string, attributes: Readonly<Record<string, string>>, ...children: Element[]): SVGElement {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

const words = (className: string, text: string): HTMLSpanElement => {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = text;
  return element;
};

const iconPath = (icon: string): string => {
  const name: string = widgetIconName(icon);
  return WIDGET_ICON_PATHS[Object.hasOwn(WIDGET_ICON_PATHS, name) ? name as WidgetIcon : 'skull'];
};

/** Plays a short movement where the person did not ask for less of it. */
function play(element: Element, frames: Keyframe[], duration: number, delay = 0): void {
  if (typeof element.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  element.animate(frames, { duration, delay, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1.2)', fill: 'backwards' });
}

/** The GM's own colour; Atlas gives a new counter white, which says nothing. */
const ownColor = (widget: PlayerWidget): string | null => (widget.color && widget.color.toLowerCase() !== '#ffffff' ? widget.color : null);

const shapeOf = (widget: PlayerWidget): string => JSON.stringify([widget.type, widget.label, widget.icon, widget.color ?? '', widget.most ?? 0]);

/** Fear: its tokens in a row, each redder than the one before, and how many there are. */
function fearRow(first: PlayerWidget): Item {
  const element = document.createElement('div');
  element.className = 'fear';
  const most = mostOf(first) ?? 0;
  const path = iconPath(first.icon);
  const tokens = Array.from({ length: most }, (_, index) => {
    const token = shape('path', { d: path, class: 'fear-token' });
    token.style.setProperty('--along', String(most > 1 ? index / (most - 1) : 1));
    return token;
  });
  const row = shape('svg', { class: 'fear-tokens', viewBox: `0 0 ${most * TOKEN_STEP - (TOKEN_STEP - ICON)} ${ICON}`, 'aria-hidden': 'true' },
    ...tokens.map((token, index) => shape('g', { transform: `translate(${index * TOKEN_STEP} 0)` }, token)));
  row.style.setProperty('--tokens', String(most));
  const color = ownColor(first);
  if (color) { element.classList.add('has-color'); element.style.setProperty('--counter-color', color); }
  const count = words('fear-count', '');
  element.append(words('fear-name', nameOf(first)), row, count);
  return {
    shape: shapeOf(first), element, value: first.value,
    show: (widget, before) => {
      const lit = Math.min(most, Math.max(0, Math.round(widget.value)));
      tokens.forEach((token, index) => { token.classList.toggle('is-lit', index < lit); });
      count.textContent = String(widget.value);
      element.style.setProperty('--share', String(most > 0 ? lit / most : 0));
      element.classList.toggle('is-high', lit * 3 >= most * 2);
      element.classList.toggle('is-full', lit >= most);
      if (before === null || before === widget.value) return;
      const was = Math.min(most, Math.max(0, Math.round(before)));
      tokens.slice(was, lit).forEach((token, index) => {
        play(token, [{ transform: 'scale(2.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], 520, index * 110);
      });
      tokens.slice(lit, was).forEach((token) => { play(token, [{ transform: 'scale(1.5)', opacity: 1 }, { transform: 'scale(1)', opacity: 0.16 }], 420); });
      play(count, [{ transform: `scale(${widget.value > before ? 1.7 : 0.7})` }, { transform: 'scale(1)' }], 420);
      if (widget.value > before) play(element, [0, -3, 3, -2, 1, 0].map((x) => ({ transform: `translateX(${x}px)` })), 420);
    },
  };
}

/** One wedge of a clock, from the top on, clockwise. */
function wedge(index: number, count: number): SVGElement {
  if (count === 1) return shape('circle', { cx: '16', cy: '16', r: String(RING), class: 'counter-wedge' });
  const at = (turn: number): string => {
    const angle = turn * 2 * Math.PI - Math.PI / 2;
    return `${(DIAL / 2 + RING * Math.cos(angle)).toFixed(2)} ${(DIAL / 2 + RING * Math.sin(angle)).toFixed(2)}`;
  };
  return shape('path', { d: `M16 16 L${at(index / count)} A${RING} ${RING} 0 0 1 ${at((index + 1) / count)} Z`, class: 'counter-wedge' });
}

/** Any other widget: a dial that says how far it is (a clock's wedges, a ring round the icon), its name and its count. */
function dial(first: PlayerWidget): Item {
  const element = document.createElement('li');
  element.className = 'counter';
  element.dataset.type = first.type;
  const most = mostOf(first);
  const wedges = first.type === 'clock' && most !== undefined && most <= MOST_WEDGES ? Array.from({ length: most }, (_, index) => wedge(index, most)) : [];
  const ring = wedges.length === 0 && most !== undefined
    ? shape('circle', { cx: '16', cy: '16', r: String(RING), class: 'counter-ring', pathLength: '100', transform: 'rotate(-90 16 16)' }) : null;
  const svg = shape('svg', { class: 'counter-dial', viewBox: `0 0 ${DIAL} ${DIAL}`, 'aria-hidden': 'true' });
  if (wedges.length > 0) svg.append(...wedges);
  else {
    const size = ring ? 17 : 24;
    if (ring) svg.append(shape('circle', { cx: '16', cy: '16', r: String(RING), class: 'counter-track' }), ring);
    svg.append(shape('g', { transform: `translate(${(DIAL - size) / 2} ${(DIAL - size) / 2}) scale(${size / ICON})` }, shape('path', { d: iconPath(first.icon), class: 'counter-icon' })));
  }
  const color = ownColor(first);
  if (color) element.style.setProperty('--counter-color', color);
  const count = words('counter-count', '');
  element.append(svg, words('counter-name', nameOf(first)), count);
  return {
    shape: shapeOf(first), element, value: first.value,
    show: (widget, before) => {
      const share = most === undefined ? 0 : Math.min(1, Math.max(0, widget.value / most));
      wedges.forEach((each, index) => { each.classList.toggle('is-filled', index < widget.value); });
      if (ring) { ring.setAttribute('stroke-dasharray', `${(share * 100).toFixed(2)} 100`); ring.classList.toggle('is-empty', share === 0); }
      count.textContent = countText(widget);
      // A timer changes every second: only what the GM steps by hand is worth a glance.
      if (before === null || before === widget.value || widget.type === 'timer') return;
      play(count, [{ transform: 'scale(1.6)' }, { transform: 'scale(1)' }], 380);
      play(svg, [{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], 380);
    },
  };
}

export class CountersView {
  private fear: Item | null = null;
  private readonly list = document.createElement('ul');
  private items = new Map<string, Item>();
  private shown: readonly PlayerWidget[] = [];

  constructor(private readonly host: HTMLElement) {
    this.list.className = 'counter-list';
    host.append(this.list);
  }

  show(widgets: readonly PlayerWidget[]): void {
    if (widgets === this.shown) return;
    this.shown = widgets;
    const fear = widgets.find((widget) => isFearCounter(widget) && (mostOf(widget) ?? 0) <= MOST_TOKENS);
    const kept = fear && this.fear?.shape === shapeOf(fear) ? this.fear : null;
    if (kept !== this.fear) this.fear?.element.remove();
    this.fear = fear ? this.draw(kept, fear, fearRow) : null;
    if (this.fear && !kept) this.host.prepend(this.fear.element);
    const items = new Map<string, Item>();
    for (const widget of widgets) {
      if (widget === fear) continue;
      const old = this.items.get(widget.id);
      items.set(widget.id, this.draw(old?.shape === shapeOf(widget) ? old : null, widget, dial));
    }
    this.items = items;
    const elements = [...items.values()].map((item) => item.element);
    if (elements.length !== this.list.children.length || elements.some((element, index) => this.list.children[index] !== element)) this.list.replaceChildren(...elements);
    this.list.hidden = elements.length === 0;
    this.host.hidden = widgets.length === 0;
  }

  private draw(kept: Item | null, widget: PlayerWidget, make: (widget: PlayerWidget) => Item): Item {
    const item = kept ?? make(widget);
    item.show(widget, kept ? kept.value : null);
    item.value = widget.value;
    return item;
  }
}
