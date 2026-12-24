// online-client/diceLookView.mts
/**
 * "Your dice" in the page's menu: a die for Hope, one for Fear and one for all others, each drawn in its colour. A tap
 * picks which one the colours below are for; the last of them is the device's own colour picker.
 */
import { LOOKED_DICE, type DiceLook, type LookedDie } from '../src/app/online/diceLook';

export const DICE_LOOK_LABEL = 'Your dice';
const NAMES: Readonly<Record<LookedDie, string>> = { hope: 'Hope', fear: 'Fear', other: 'Others' };
/** What the dice look like while the player picked nothing. */
const PLAIN: Readonly<Record<LookedDie, string>> = { hope: '#ca8a04', fear: '#1f1e21', other: '#6b7280' };
const COLORS: ReadonlyArray<readonly [string, string]> = [
  ['#f5f1e6', 'Bone'], ['#ca8a04', 'Gold'], ['#ea580c', 'Orange'], ['#b91c1c', 'Red'], ['#db2777', 'Pink'], ['#7c3aed', 'Violet'],
  ['#1d4ed8', 'Blue'], ['#0891b2', 'Teal'], ['#15803d', 'Green'], ['#78350f', 'Brown'], ['#94a3b8', 'Silver'], ['#1f1e21', 'Black'],
];

/** Dark numerals on a light die, light ones on a dark die. */
export function inkOn(color: string): '#111111' | '#ffffff' {
  const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255) as [number, number, number];
  return 0.299 * red + 0.587 * green + 0.114 * blue > 0.6 ? '#111111' : '#ffffff';
}

const SVG = 'http://www.w3.org/2000/svg';

export class DiceLookView {
  private readonly dice = new Map<LookedDie, HTMLButtonElement>();
  private readonly swatches = new Map<string, HTMLButtonElement>();
  private readonly custom: HTMLInputElement;
  private readonly reset: HTMLButtonElement;
  private readonly hint: HTMLElement;
  private chosen: LookedDie = 'hope';

  constructor(root: HTMLElement, private look: DiceLook, private readonly onChange: (look: DiceLook) => void) {
    const doc = root.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] => {
      const element = doc.createElement(tag);
      element.className = className;
      element.textContent = text;
      return element;
    };
    const button = (className: string, text: string, run: () => void): HTMLButtonElement => {
      const element = el('button', className, text);
      element.type = 'button';
      element.addEventListener('click', run);
      return element;
    };
    const label = el('span', 'dice-display-label', DICE_LOOK_LABEL);
    label.id = 'dice-look-label';
    const dice = el('div', 'segmented dice-look-dice');
    dice.setAttribute('role', 'group');
    dice.setAttribute('aria-labelledby', label.id);
    for (const die of LOOKED_DICE) {
      const choice = button('segmented-option dice-look-die', '', () => {
        this.chosen = die;
        this.render();
      });
      choice.append(this.shape(doc), el('span', '', NAMES[die]));
      this.dice.set(die, choice);
      dice.append(choice);
    }
    const colors = el('div', 'dice-look-colors');
    colors.setAttribute('role', 'group');
    colors.setAttribute('aria-label', 'Colour');
    for (const [color, name] of COLORS) {
      const swatch = button('dice-look-color', '', () => this.pick(color));
      swatch.setAttribute('aria-label', name);
      swatch.style.setProperty('--die', color);
      this.swatches.set(color, swatch);
      colors.append(swatch);
    }
    const own = el('label', 'dice-look-color dice-look-own');
    this.custom = el('input', '');
    this.custom.type = 'color';
    this.custom.setAttribute('aria-label', 'Another colour');
    this.custom.addEventListener('change', () => this.pick(this.custom.value.toLowerCase()));
    own.append(this.custom);
    colors.append(own);
    this.hint = el('p', 'menu-hint');
    this.reset = button('secondary dice-look-reset', 'Back to the usual colours', () => {
      this.look = {};
      this.render();
      this.onChange(this.look);
    });
    root.replaceChildren(label, dice, colors, this.hint, this.reset);
    this.render();
  }

  get value(): DiceLook {
    return this.look;
  }

  private shape(doc: Document): SVGElement {
    const svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = (d: string, className: string): void => {
      const element = doc.createElementNS(SVG, 'path');
      element.setAttribute('d', d);
      element.setAttribute('class', className);
      svg.append(element);
    };
    // A d12 seen on a face: its outline, and the edges to the face in front.
    path('M12 1.2 18.4 3.3 22.3 8.7V15.3L18.4 20.7 12 22.8 5.6 20.7 1.7 15.3V8.7L5.6 3.3Z', 'dice-look-body');
    path('M12 1.2V5.6M22.3 8.7 18.1 10M18.4 20.7 15.8 17.2M5.6 20.7 8.2 17.2M1.7 8.7 5.9 10M12 5.6 18.1 10 15.8 17.2H8.2L5.9 10Z', 'dice-look-edges');
    return svg;
  }

  private pick(color: string): void {
    this.look = { ...this.look, [this.chosen]: color };
    this.render();
    this.onChange(this.look);
  }

  private render(): void {
    for (const [die, button] of this.dice) {
      const color = this.look[die] ?? PLAIN[die];
      button.setAttribute('aria-pressed', String(die === this.chosen));
      button.style.setProperty('--die', color);
      button.style.setProperty('--ink', inkOn(color));
    }
    const now = this.look[this.chosen];
    for (const [color, swatch] of this.swatches) swatch.setAttribute('aria-pressed', String(color === now));
    this.custom.value = now ?? PLAIN[this.chosen];
    this.custom.parentElement?.classList.toggle('is-picked', now !== undefined && !this.swatches.has(now));
    this.hint.textContent = this.chosen === 'other' ? 'Damage and every other die, on your screen.' : `Everyone sees your ${NAMES[this.chosen]} Die in it.`;
    this.reset.hidden = Object.keys(this.look).length === 0;
  }
}
