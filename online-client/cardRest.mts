// online-client/cardRest.mts
/**
 * "Rest" on the player's sheet, under the values it brings back: opens the choice of a short or a long rest and of two
 * moves, and asks the GM. Once they allow it the moves stand in the sheet's bar (`restOffers.ts`), and this says so.
 */
import type { CardPlay, CardState } from '../packages/atlas-host/src/sheets/cardPlay';
import { moveDoes, shortRestsLeft } from '../packages/atlas-host/src/sheets/cardRest';
import { moveName, movesOf, movesText, MOVES_A_REST, restName, REST_MOVES, type RestKind, type RestMove } from '../packages/atlas-host/src/sheets/restMoves';

export interface RestActions {
  ask(rest: RestKind, moves: RestMove[]): void;
  cancel(): void;
}

/** The moves picked after a tap on `move`: once, twice, then not at all; with two others picked it takes the place of the first. */
export function pickMove(picked: readonly RestMove[], move: RestMove): RestMove[] {
  if (picked.length < MOVES_A_REST) return [...picked, move];
  return picked.includes(move) ? picked.filter((other) => other !== move) : [...picked.slice(1), move];
}

export function restPanel(doc: Document, play: CardPlay, actions: RestActions): { element: HTMLElement; show: (state: CardState | undefined) => void } {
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
  let state: CardState | undefined;
  let kind: RestKind = 'short';
  let picked: RestMove[] = [];
  let opened = false;

  const element = el('div', 'connect-rest');
  const open = button('connect-use connect-hit-open', 'Rest', () => {
    opened = true;
    kind = shortRestsLeft(play, state) === 0 ? 'long' : 'short';
    picked = [];
    draw();
    form.scrollIntoView?.({ block: 'nearest' });
    kinds.get(kind)?.focus({ preventScroll: true });
  });
  const form = el('div', 'connect-ask');
  const kindRow = el('div', 'connect-ask-choices');
  kindRow.setAttribute('role', 'group');
  kindRow.setAttribute('aria-label', 'Kind of rest');
  const kinds = new Map<RestKind, HTMLButtonElement>();
  for (const rest of ['short', 'long'] as const) {
    const choice = button('connect-toggle', '', () => {
      kind = rest;
      picked = picked.filter((move) => movesOf(rest).includes(move));
      draw();
    });
    kinds.set(rest, choice);
    kindRow.append(choice);
  }
  const hint = el('span', 'connect-thing-about', 'Pick two moves. The same one twice is fine.');
  const moves = el('div', 'connect-moves');
  const rows = REST_MOVES.map((move) => {
    const row = button('connect-move', '', () => {
      picked = pickMove(picked, move);
      draw();
    });
    const name = el('span', 'connect-thing-name');
    const does = el('span', 'connect-thing-about');
    const times = el('span', 'connect-move-times');
    const words = el('span', 'connect-thing-words');
    words.append(name, does);
    row.append(words, times);
    moves.append(row);
    return { move, row, name, does, times };
  });
  const answers = el('div', 'connect-ask-answers');
  const yes = button('connect-use is-yes', 'Ask your GM', () => {
    opened = false;
    actions.ask(kind, picked);
  });
  answers.append(yes, button('connect-use is-quiet', 'Cancel', () => {
    opened = false;
    draw();
    open.focus({ preventScroll: true });
  }));
  form.append(kindRow, hint, moves, answers);

  const taken = el('div', 'connect-rest-taken');
  const says = el('span', 'connect-thing-words');
  says.setAttribute('role', 'status');
  const back = button('connect-use is-quiet', 'Take back', () => actions.cancel());
  taken.append(says, back);
  element.append(open, form, taken);

  function draw(): void {
    const rest = state?.rest;
    taken.hidden = !rest;
    open.hidden = opened || rest !== undefined;
    form.hidden = !opened || rest !== undefined;
    if (rest) {
      says.textContent = rest.granted ? `Your ${restName(rest.rest)}: your moves wait at the bottom of the sheet.` : `Asked your GM for a ${restName(rest.rest)}: ${movesText(rest.moves, rest.rest)}.`;
      back.textContent = rest.granted ? 'End the rest' : 'Take back';
      return;
    }
    if (!opened) return;
    const left = shortRestsLeft(play, state);
    kinds.get('short')!.textContent = left === null ? 'Short rest' : `Short rest (${left} left)`;
    kinds.get('short')!.disabled = left === 0;
    kinds.get('long')!.textContent = 'Long rest';
    for (const [rest, choice] of kinds) choice.setAttribute('aria-pressed', String(rest === kind));
    for (const { move, row, name, does, times } of rows) {
      const count = picked.filter((other) => other === move).length;
      row.hidden = !movesOf(kind).includes(move);
      row.setAttribute('aria-pressed', String(count > 0));
      name.textContent = moveName(move, kind);
      const said = moveDoes(play, state, move, kind);
      does.textContent = (move === 'wounds' || move === 'armor') && said.startsWith('Clears') ? `${said}, yours or an ally\u2019s` : said;
      times.textContent = count > 1 ? '\u00d72' : count === 1 ? '\u2713' : '';
      if (count > 1) row.setAttribute('aria-description', 'Picked twice');
      else row.removeAttribute('aria-description');
    }
    yes.disabled = picked.length < MOVES_A_REST;
  }
  draw();
  return {
    element,
    show: (now) => {
      state = now;
      draw();
    },
  };
}

export const REST_CSS = `
.connect-rest { grid-column: 1 / -1; margin-top: 4px; padding-top: 6px; border-top: 1px solid var(--background-modifier-border, #8886); }
.connect-rest [hidden] { display: none !important; }
.connect-moves { display: grid; gap: 6px; }
.connect-move {
  appearance: none; -webkit-appearance: none; box-sizing: border-box; display: flex; align-items: center; gap: 10px; width: 100%; height: auto; min-height: 44px; margin: 0; padding: 7px 11px;
  border: 1px solid var(--background-modifier-border, #8886); border-radius: 10px; box-shadow: none; background: transparent; color: var(--text-normal, inherit); font: inherit; line-height: 1.35;
  text-align: start; white-space: normal; cursor: pointer; touch-action: manipulation; user-select: none; -webkit-user-select: none;
}
.connect-move[aria-pressed="true"] { border-color: var(--text-accent, #7c5cff); background: color-mix(in oklch, var(--text-accent, #7c5cff) 14%, transparent); }
.connect-move-times { flex: none; min-width: 20px; color: var(--text-accent, #7c5cff); font-size: 15px; font-weight: 700; text-align: end; }
.connect-move:focus-visible { outline: 2px solid var(--text-accent, #7c5cff); outline-offset: 1px; }
.connect-rest .connect-toggle:disabled { opacity: 0.45; cursor: default; }
.connect-rest-taken { display: flex; align-items: center; gap: 10px; padding: 4px 0 2px; font-size: 13px; line-height: 1.4; }
`;
