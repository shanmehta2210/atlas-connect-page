// online-client/cardGear.mts
/**
 * What a hero owns, on the player's sheet: what they have on, and what is in their pack, each with the button that puts
 * it on, away, or uses it up. Stands where the card has its tables of the pack, in their place. Putting a weapon on asks
 * which one makes room and whether it is done in danger; using something up asks first, as it is then gone.
 */
import { boonText, mostOf, settleUse, wayText, type CardItem, type CardPlay, type CardState } from '../packages/atlas-host/src/sheets/cardPlay';

export interface GearActions {
  wear(item: CardItem, away: string[], danger: boolean): void;
  stow(item: CardItem): void;
  spend(item: CardItem, way: number, amount: number): void;
}

export interface GearNow {
  state?: CardState | undefined;
  /** The thing whose change the GM's side is making; nothing else can be changed meanwhile. */
  changing: string | null;
}

type Hand = CardItem['hand'];
/** Which of the weapons in hand make room for another, as the book has it: one primary and one secondary, or one for both hands. */
export function makeRoom(worn: readonly CardItem[], hand: Hand): string[] {
  const goes = (other: Hand): boolean => {
    if (hand === undefined || other === undefined) return worn.length === 1 && hand !== 'secondary';
    return hand === 'both' || other === 'both' || hand === other;
  };
  return worn.filter((item) => goes(item.hand)).map(({ id }) => id);
}

const HANDS: Readonly<Record<NonNullable<Hand>, string>> = { primary: 'primary', secondary: 'secondary', both: 'two-handed' };

/** Puts the hero's things in place of the card's tables of their pack; what shows them as they are now, or null where there are none. */
export function gearList(root: HTMLElement, play: CardPlay, actions: GearActions | null): ((now: GearNow) => void) | null {
  const { gear } = play;
  const doc = root.ownerDocument;
  const blocks = [...root.querySelectorAll<HTMLElement>('[data-connect-gear]')];
  if (!gear?.length) return null;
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
  const shows: Array<(now: GearNow) => void> = [];
  let now: GearNow = { changing: null };
  const worn = gear.filter((item) => item.worn);
  const pack = gear.filter((item) => !item.worn);
  const home = el('div', 'atlas-sb-item connect-gear');
  home.dataset.block = 'gear';
  /** The question that is open, one at a time. */
  let closeOpen: (() => void) | null = null;

  const line = (item: CardItem): HTMLElement => {
    const row = el('div', 'connect-thing');
    const words = el('div', 'connect-thing-words');
    const name = el('span', 'connect-thing-name', item.name);
    if (item.count) name.append(el('span', 'connect-thing-count', ` \u00d7${item.count}`));
    words.append(name);
    const about = [item.about ?? '', item.hand ? HANDS[item.hand] : ''].filter(Boolean).join(' \u00b7 ');
    if (about) words.append(el('span', 'connect-thing-about', about));
    // A feature of what is on stands in full where it is used.
    if (item.says && !item.worn) words.append(el('span', 'connect-thing-about', item.says));
    row.append(words);
    if (!actions) return row;
    const ask = item.kind === 'item' ? spending(item) : item.worn ? null : wearing(item);
    if (item.kind === 'item' && !ask) return row;
    const label = item.kind === 'item' ? 'Use' : item.worn ? 'Unequip' : 'Equip';
    const act = button(item.worn ? 'connect-use connect-act is-quiet' : 'connect-use connect-act', label, () => {
      if (now.changing !== null) return;
      if (!ask) actions.stow(item);
      else if (ask.element.hidden) {
        closeOpen?.();
        ask.open();
        ask.element.hidden = false;
        act.setAttribute('aria-expanded', 'true');
        closeOpen = () => {
          ask.element.hidden = true;
          act.setAttribute('aria-expanded', 'false');
          closeOpen = null;
        };
        ask.element.scrollIntoView?.({ block: 'nearest' });
      } else closeOpen?.();
    });
    act.setAttribute('aria-label', `${label}: ${item.name}`);
    if (ask) act.setAttribute('aria-expanded', 'false');
    row.append(act);
    if (ask) {
      ask.element.hidden = true;
      row.append(ask.element);
    }
    shows.push(({ changing }) => {
      act.disabled = changing !== null;
      act.setAttribute('aria-busy', String(changing === item.id));
      ask?.show();
    });
    return row;
  };

  interface Question { element: HTMLElement; open(): void; show(): void }
  const answers = (...buttons: HTMLElement[]): HTMLElement => {
    const row = el('div', 'connect-ask-answers');
    row.append(...buttons, button('connect-use is-quiet', 'Cancel', () => closeOpen?.()));
    return row;
  };
  const toggle = (text: string, on: () => boolean, flip: () => void): { element: HTMLButtonElement; show(): void } => {
    const element = button('connect-toggle', text, () => {
      flip();
      show();
    });
    const show = (): void => element.setAttribute('aria-pressed', String(on()));
    show();
    return { element, show };
  };

  /** Which weapon makes room, and whether it costs a Stress; an armor goes on in place of the one there is. */
  function wearing(item: CardItem): Question {
    const element = el('div', 'connect-ask');
    const others = worn.filter(({ kind }) => kind === item.kind);
    const away = new Set<string>();
    let danger = false;
    const yes = button('connect-use is-yes', 'Equip', () => {
      closeOpen?.();
      actions!.wear(item, item.kind === 'weapon' ? [...away] : [], danger);
    });
    const toggles: Array<{ element: HTMLButtonElement; show(): void }> = [];
    if (item.kind === 'armor') element.append(el('span', '', others[0] ? `${others[0].name} goes into your pack. Not possible while in danger.` : 'Not possible while in danger.'));
    else {
      if (others.length > 0) {
        element.append(el('span', '', 'Put away for it:'));
        for (const other of others) toggles.push(toggle(other.name, () => away.has(other.id), () => { if (!away.delete(other.id)) away.add(other.id); }));
      }
      if (play.tracks.some((track) => track.of === 'stress' && !track.fixed)) toggles.push(toggle('In danger: mark a Stress', () => danger, () => { danger = !danger; }));
      const row = el('div', 'connect-ask-choices');
      row.append(...toggles.map((one) => one.element));
      element.append(row);
    }
    element.append(answers(yes));
    return {
      element,
      open: () => {
        away.clear();
        danger = false;
        for (const id of makeRoom(others, item.hand)) away.add(id);
        toggles.forEach((one) => one.show());
      },
      show: () => undefined,
    };
  }

  /** Says what using it up does, once for each way there is; null for a thing that is not used up. */
  function spending(item: CardItem): Question | null {
    if (!item.ways) return null;
    const element = el('div', 'connect-ask');
    element.append(el('span', '', item.count ? `Use up one of ${item.count}?` : 'Use it up? It is then gone from your pack.'));
    const amounts = item.ways.map(() => 1);
    const buttons = (item.ways.length > 0 ? item.ways : [[]]).map((way, index) => {
      const any = way.find((use) => use.cost.some((price) => price.any));
      const act = button('connect-use is-yes', '', () => {
        closeOpen?.();
        actions!.spend(item, index, amounts[index] ?? 1);
      });
      const count = el('span', 'connect-pick-count');
      const step = (by: 1 | -1): HTMLButtonElement => {
        const stepper = button('connect-step', by > 0 ? '+' : '\u2212', () => {
          amounts[index] = (amounts[index] ?? 1) + by;
          showWay();
        });
        stepper.setAttribute('aria-label', by > 0 ? 'One more' : 'One less');
        return stepper;
      };
      const less = step(-1);
      const more = step(1);
      const showWay = (): void => {
        const most = any ? Math.max(1, mostOf(play, any, now.state) ?? 1) : 1;
        const amount = amounts[index] = Math.max(1, Math.min(most, amounts[index] ?? 1));
        count.textContent = String(amount);
        less.disabled = amount <= 1;
        more.disabled = amount >= most;
        const boons = (item.boons ?? []).map(boonText).join(', ');
        act.textContent = way.length > 0 ? wayText(play, way, now.state, amount) : boons || 'Use it';
        act.disabled = way.some((use) => 'refused' in settleUse(play, use, now.state, amount));
      };
      const picked = el('span', 'connect-pick');
      picked.append(less, count, more);
      return { elements: any ? [picked, act] : [act], showWay };
    });
    element.append(answers(...buttons.flatMap(({ elements }) => elements)));
    const show = (): void => buttons.forEach(({ showWay }) => showWay());
    return { element, open: show, show };
  }

  const group = (title: string, items: readonly CardItem[], empty: string): void => {
    home.append(el('div', 'connect-rows-heading', title));
    const box = el('div', 'connect-things');
    if (items.length > 0) box.append(...items.map(line));
    else box.append(el('div', 'connect-thing connect-thing-about', empty));
    home.append(box);
  };
  if (worn.length > 0 || pack.some(({ kind }) => kind !== 'item')) group('Equipped', worn, 'Nothing');
  group('In your pack', pack, 'Nothing');

  const place = blocks[0] ?? null;
  if (place) {
    place.before(home);
    blocks.forEach((block) => block.remove());
  } else {
    // The card shows no table of the pack, as it is empty: under the tab for it, else at the end.
    const tab = [...root.querySelectorAll<HTMLElement>('[data-connect-tab]')].find((candidate) => /item|inventor|equipment|pack/i.test(candidate.textContent ?? ''));
    const panel = tab ? [...root.querySelectorAll<HTMLElement>('[data-connect-panel]')].find((candidate) => candidate.dataset.connectPanel === tab.dataset.connectTab) : null;
    (panel?.querySelector('.atlas-sb-stack') ?? panel ?? root.querySelector('.atlas-sb-columns') ?? root).append(home);
  }
  return (next) => {
    now = next;
    shows.forEach((show) => show(next));
  };
}

export const GEAR_CSS = `
.connect-gear { display: grid; gap: 6px; font-size: var(--font-ui-small, 13px); line-height: 1.4; }
.connect-gear > .connect-rows-heading:not(:first-child) { margin-top: 10px; }
.connect-things { border: 1px solid var(--background-modifier-border, #8886); border-radius: 12px; }
.connect-thing { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 9px 10px 9px 12px; }
.connect-thing + .connect-thing { border-top: 1px solid var(--background-modifier-border, #8886); }
.connect-thing-words { display: grid; flex: 1 1 0; gap: 1px; min-width: 0; overflow-wrap: anywhere; }
.connect-thing-name { font-size: 14px; font-weight: 600; }
.connect-thing-count { color: var(--text-accent, #7c5cff); font-variant-numeric: tabular-nums; }
.connect-thing-about { color: var(--text-muted, inherit); font-size: 12px; }
.connect-act { flex: none; min-width: 76px; align-items: center; }
.connect-use.is-quiet { border-color: var(--background-modifier-border, #8886); background: transparent; color: var(--text-normal, inherit); }
.connect-act:disabled { opacity: 0.5; cursor: default; }
/* The bar for rolls lies over the sheet's end, the tabs over its start. */
.connect-ask { scroll-margin: 120px 0 150px; display: grid; flex: 1 1 100%; gap: 8px; padding: 10px; border-radius: 9px; background: color-mix(in oklch, var(--text-accent, #7c5cff) 8%, transparent); }
.connect-ask-choices, .connect-ask-answers { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.connect-ask-choices:empty { display: none; }
.connect-use.is-yes { border-color: var(--text-accent, #7c5cff); background: var(--text-accent, #7c5cff); color: var(--text-on-accent, #fff); }
.connect-use.is-yes:disabled { opacity: 0.45; cursor: default; }
.connect-toggle {
  appearance: none; -webkit-appearance: none; box-sizing: border-box; display: inline-flex; align-items: center; gap: 7px; min-height: 36px; margin: 0; padding: 5px 11px; border: 1px solid var(--background-modifier-border, #8886);
  border-radius: 99px; box-shadow: none; background: transparent; color: var(--text-normal, inherit); font: inherit; font-size: 13px; cursor: pointer; touch-action: manipulation; user-select: none; -webkit-user-select: none;
}
.connect-toggle::before { content: ''; width: 9px; height: 9px; border: 1.5px solid currentColor; border-radius: 3px; }
.connect-toggle[aria-pressed="true"] { border-color: var(--text-accent, #7c5cff); color: var(--text-accent, #7c5cff); font-weight: 600; }
.connect-toggle[aria-pressed="true"]::before { background: currentColor; }
`;
