import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SheetView } from '../../../online-client/sheetView.mts';
import type { CardPlay, CardState, RollFrom, SheetPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';
import { buildSheet, type TokenSheet } from '../../../packages/atlas-host/src/sheets/sheets';
import type { DiceLogEntry } from '../../../src/app/online/tools/toolMessages';

const STRESS = { of: 'stress', amount: 1 } as const;
const PLAY: CardPlay = {
  duality: true, bonuses: [], proficiency: { base: 1 },
  tracks: [{ key: 'hope', label: 'Hope', max: 6, counts: 'down', of: 'hope' }, { key: 'stress', label: 'Stress', max: 6, counts: 'up', of: 'stress' }],
  keeps: [{ id: 'shell', name: 'Lucky Shell', as: 'number', label: 'Your number', least: 1, most: 12 }],
  uses: [
    { id: 'shell', name: 'Lucky Shell', cost: [], gain: [{ of: 'hope', amount: 1 }], keep: 'shell', when: { after: 'duality', die: 'either', shows: 'kept' } },
    { id: 'shell~2', name: 'Lucky Shell', cost: [], gain: [STRESS], keep: 'shell', when: { after: 'duality', die: 'either', shows: 'kept' } },
    { id: 'oar', name: 'Oar', cost: [], gain: [], weapon: 'Oar', roll: { name: 'Attack', bonus: 1, attack: true } }, { id: 'oar~2', name: 'Oar', cost: [], gain: [], weapon: 'Oar', damage: { dice: '1d8' } },
    { id: 'soaked', name: 'Soaked', cost: [], gain: [], weapon: 'Oar', when: { after: 'attack' }, damage: { dice: '1d6', other: true }, results: [{ least: 1, most: 1, text: 'You must mark a Stress.', options: [{ cost: [STRESS], gain: [] }] }] },
    { id: 'spin', name: 'Spin', cost: [{ of: 'hope', amount: 1 }], gain: [], again: { of: 'either' }, when: { after: 'attack' } }, { id: 'pick', name: 'Pick', cost: [], gain: [], again: { of: 'damage' }, when: { after: 'damage' } },
  ],
};
const HTML = '<div class="atlas-statblock"><span data-connect-track="hope" class="atlas-sb-track-boxes" role="meter"></span><span data-connect-keep="shell"></span><span data-connect-uses="shell shell~2 oar oar~2 spin"></span></div>';

let view: SheetView | null = null;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  view?.dispose();
  document.body.replaceChildren();
  vi.useRealTimers();
});

function setup(marks: Record<string, number> = { hope: 2, stress: 3 }, kept: Record<string, number> = {}) {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K): HTMLElementTagNameMap[K] => document.body.appendChild(document.createElement(tag));
  const parts = { panel: make('aside'), body: make('div'), tabs: make('div'), closeButton: make('button'), toggleButton: make('button') };
  let seq = 0;
  const onPlay = vi.fn((_tokenId: string, _play: SheetPlay): number | null => { seq += 1; return seq; });
  const sheets = new SheetView({ ...parts, onRoll: () => true, onPlay });
  view = sheets;
  let state: CardState = { marks, kept };
  sheets.receive([{ tokenId: 'a', name: 'Anna', resources: [], sheet: buildSheet({ name: 'Anna' }), state, card: { html: HTML, css: '', variables: {}, rolls: [], play: PLAY } } as TokenSheet]);
  parts.toggleButton.click();
  const bar = (): ShadowRoot => parts.panel.querySelector('.sheet-bar')!.shadowRoot!;
  const card = (): ShadowRoot => parts.body.querySelector('.sheet-card')!.shadowRoot!;
  const visible = (selector: string): HTMLElement[] => [...bar().querySelectorAll<HTMLElement>(selector)].filter((element) => !element.closest('[hidden]'));
  let rolls = 0;
  const landed = (dice: DiceLogEntry['dice'], from: Partial<RollFrom>): void => {
    rolls += 1;
    sheets.ownRoll({ id: `r${rolls}`, name: 'Anna', formula: '', modifier: 0, total: dice.reduce((sum, { value }) => sum + value, 0), mine: true, at: 0, dice, from: { tokenId: 'a', ...from } });
  };
  return {
    ...parts, onPlay, bar, card, visible, rows: () => visible('.offer').map((row) => [row.querySelector('.words')!.textContent, ...[...row.querySelectorAll<HTMLElement>('.take')].filter((way) => !way.closest('[hidden]')).map((way) => `[${way.textContent}]`)].join(' ')),
    press: (text: string) => visible('button').find((button) => button.textContent === text)!.click(), sent: () => onPlay.mock.lastCall?.[1], said: () => visible('.message').map((message) => message.textContent),
    check: (hope: number, fear: number, from: Partial<RollFrom> = {}) => landed([{ die: 'd12', value: hope, colorName: 'Hope' }, { die: 'd12', value: fear, colorName: 'Fear' }], from), damage: (use: string, ...values: number[]) => landed(values.map((value) => ({ die: 'd8', value })), { use }),
    answer: (next: CardState) => { state = next; sheets.receiveState({ tokenId: 'a', resources: [], state, seq }); }, refuse: () => sheets.receiveRefusal({ tokenId: 'a', refusal: { reason: 'busy' }, seq }), sheets,
  };
}

describe('what a roll brings, in the bar of the sheet', () => {
  it('is a row for each, gone once it is taken, and there again where the GM did not do it', () => {
    const t = setup({ hope: 2, stress: 3 }, { shell: 7 });
    t.check(7, 3);
    expect(t.rows()).toEqual(['With Hope [Gain a Hope]', 'Lucky Shell: a 7 on the Hope Die [Gain a Hope] [Clear a Stress]']);
    t.press('Clear a Stress');
    expect([t.sent(), t.rows()]).toEqual([{ kind: 'use', use: 'shell~2' }, ['With Hope [Gain a Hope]']]);
    t.refuse();
    expect(t.rows()).toHaveLength(2);
    t.press('Clear a Stress');
    t.answer({ marks: { hope: 2, stress: 2 }, kept: { shell: 7 } });
    expect(t.rows()).toEqual(['With Hope [Gain a Hope]']);
    t.press('Gain a Hope');
    t.answer({ marks: { hope: 3, stress: 2 }, kept: { shell: 7 } });
    expect(t.rows()).toEqual([]);
  });

  it('is waved away with its cross, and by the next roll', () => {
    const t = setup({ hope: 2, stress: 3 }, { shell: 7 });
    t.check(7, 3);
    t.visible('.away')[1]!.click();
    expect(t.rows()).toEqual(['With Hope [Gain a Hope]']);
    t.check(9, 3);
    expect(t.rows()).toEqual(['With Hope [Gain a Hope]']);
    t.check(3, 9);
    expect([t.rows(), t.onPlay.mock.calls]).toEqual([[], []]);
  });

  it('keeps to one line what may be done after any roll, until the player opens it', () => {
    const t = setup();
    t.check(3, 9, { use: 'oar' });
    expect(t.rows()).toEqual(['Soaked [Roll 1d6]', 'Roll again?']);
    t.press('Roll again?');
    expect(t.rows()[1]).toBe('Roll again? [Spin, Hope Die · Spend a Hope] [Spin, Fear Die · Spend a Hope]');
    // It stays open while other rows come and go.
    t.press('Roll 1d6');
    t.answer({ marks: { hope: 2, stress: 3 } });
    expect(t.rows()[0]).toBe('Roll again? [Spin, Hope Die · Spend a Hope] [Spin, Fear Die · Spend a Hope]');
    t.press('Spin, Fear Die · Spend a Hope');
    expect(t.sent()).toEqual({ kind: 'use', use: 'spin', roll: 'r1', dice: [1] });
  });

  it('says which die goes again only where the dice lie, and sends the ones picked', () => {
    const t = setup();
    t.card().querySelector<HTMLElement>('[aria-label^="Spin"]')!.click();
    expect([t.onPlay.mock.calls, t.said()]).toEqual([[], ['Roll first, then pick the dice down here.']]);
    t.damage('oar~2', 2, 6);
    t.press('Roll dice again?');
    const pick = (): HTMLButtonElement => t.visible('.take')[0] as HTMLButtonElement;
    expect([t.visible('.die').map((die) => die.textContent), pick().disabled]).toEqual([['2', '6'], true]);
    t.press('2');
    expect([pick().disabled, t.visible('.die').map((die) => die.getAttribute('aria-pressed'))]).toEqual([false, ['true', 'false']]);
    pick().click();
    expect(t.sent()).toEqual({ kind: 'use', use: 'pick', roll: 'r1', dice: [0] });
  });

  it('tells what the die of a weapon means, or that nothing happens', () => {
    const t = setup();
    t.check(3, 9, { use: 'oar' });
    t.damage('soaked', 4);
    expect(t.said()).toEqual(['Soaked: 4, nothing happens.']);
    t.damage('soaked', 1);
    expect(t.rows()).toContain('Soaked: a 1You must mark a Stress. [Mark a Stress]');
    t.press('Mark a Stress');
    expect(t.sent()).toEqual({ kind: 'mark', values: { stress: 4 } });
  });

  it('makes the damage of a critical attack a critical one by itself, for that damage only', () => {
    const t = setup();
    const critical = (): string | null | undefined => t.visible('button').find((button) => button.textContent === 'Critical')?.getAttribute('aria-pressed');
    t.check(5, 5, { use: 'oar' });
    expect(critical()).toBe('true');
    t.card().querySelector<HTMLElement>('[aria-label^="Oar: 1d8"]')!.click();
    expect([t.sent(), critical()]).toEqual([{ kind: 'use', use: 'oar~2', critical: true }, undefined]);
    // Another critical roll is asked about; a reaction is none.
    t.check(5, 5);
    expect(critical()).toBe('false');
    t.check(5, 5, { use: 'oar', reaction: true });
    expect(critical()).toBeUndefined();
  });

  it("marks the closed sheet's button, for what the numbers brought", () => {
    const t = setup();
    t.closeButton.click();
    const marked = (): [boolean, string | null] => [t.toggleButton.classList.contains('has-offer'), t.toggleButton.getAttribute('aria-description')];
    t.check(9, 3);
    expect(marked()).toEqual([true, 'Your roll brings something']);
    t.toggleButton.click();
    expect(marked()).toEqual([false, null]);
    t.closeButton.click();
    expect(marked()[0]).toBe(true);
    // Dice that may be rolled again after any attack are nothing to call for.
    t.damage('oar~2', 4);
    t.check(3, 9);
    expect(marked()[0]).toBe(false);
  });
});

describe('the number beside an ability, on the sheet', () => {
  it('shows at once, and goes back where the GM did not take it', () => {
    const t = setup();
    const open = (): string => t.card().querySelector('.connect-keep')!.textContent!;
    expect(open()).toBe('Pick your number');
    t.card().querySelector<HTMLElement>('[aria-label="Your number: 7"]')!.click();
    expect([t.sent(), open()]).toEqual([{ kind: 'keep', keep: 'shell', value: 7 }, 'Your number: 7']);
    t.refuse();
    expect(open()).toBe('Pick your number');
    t.card().querySelector<HTMLElement>('[aria-label="Your number: 8"]')!.click();
    t.answer({ marks: { hope: 2, stress: 3 }, kept: { shell: 8 } });
    expect(open()).toBe('Your number: 8');
    t.check(3, 8);
    expect(t.rows()).toEqual(['Lucky Shell: an 8 on the Fear Die [Gain a Hope] [Clear a Stress]']);
  });
});
