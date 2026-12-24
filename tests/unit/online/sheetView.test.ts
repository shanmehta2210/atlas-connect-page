import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SheetView } from '../../../online-client/sheetView.mts';
import type { CardPlay, CardState, SheetPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';
import { buildSheet, type TokenSheet } from '../../../packages/atlas-host/src/sheets/sheets';
import type { PlayerToken } from '../../../src/app/online/scene/sceneTypes';
import { playerScene, playerToken } from './sceneFixtures';
import type { DiceLogEntry } from '../../../src/app/online/tools/toolMessages';

let last: SheetView | null = null;

function setup() {
  last?.dispose();
  document.body.replaceChildren();
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K): HTMLElementTagNameMap[K] => document.body.appendChild(document.createElement(tag));
  const parts = { panel: make('aside'), body: make('div'), tabs: make('div'), closeButton: make('button'), toggleButton: make('button') };
  const onRoll = vi.fn(() => true);
  let seq = 0;
  const onPlay = vi.fn((_tokenId: string, _play: SheetPlay): number | null => { seq += 1; return seq; });
  const view = new SheetView({ ...parts, onRoll, onPlay });
  last = view;
  return { view, onRoll, onPlay, ...parts };
}

const sheet = buildSheet({ name: 'Anna', stats: [10, 16, 10, 10, 10, 10], actions: [{ name: 'Dagger', desc: '<b>x</b> +6 to hit. Hit: 1d4 + 4.' }] });
const entry = (tokenId: string, name: string): TokenSheet => ({ tokenId, name, resources: [{ name: 'HP', current: 7, max: 12 }], sheet });

describe('the sheet drawer', () => {
  it("shows Atlas's card where the GM sent one, its dice links asking the GM to roll, without the numbers the token's bars show", () => {
    const t = setup();
    t.view.receive([{
      ...entry('a', 'Anna'),
      card: {
        html: '<div class="atlas-statblock"><h1>Anna</h1><span class="atlas-dice-link" data-connect-roll="0" role="button" tabindex="0">Claws</span></div>',
        css: '', variables: {}, rolls: [{ formula: '+4', text: 'Claws', label: 'Attack' }],
      },
    }]);
    t.toggleButton.click();
    const host = t.body.querySelector<HTMLElement>('.sheet-card')!;
    expect(t.body.firstElementChild).toBe(host);
    // The card in place of the text sheet: no second name, no text sheet's rolls.
    expect(t.body.querySelector('.sheet-name')).toBeNull();
    expect(t.body.querySelectorAll('.sheet-roll')).toHaveLength(0);
    expect(t.body.textContent).not.toContain('HP7 / 12');
    const link = host.shadowRoot!.querySelector<HTMLElement>('.atlas-dice-link')!;
    expect(link.getAttribute('aria-label')).toBe('Roll Attack: +4');
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'card', index: 0, text: 'Claws', side: 'advantage' });
  });

  it('shows its button only while the player has sheets', () => {
    const t = setup();
    expect(t.toggleButton.hidden).toBe(true);
    t.view.receive([entry('a', 'Anna')]);
    expect(t.toggleButton.hidden).toBe(false);
    t.view.receive([]);
    expect(t.toggleButton.hidden).toBe(true);
  });

  it('writes the sheet as text, and asks the GM to roll what is clicked', () => {
    const t = setup();
    t.view.receive([entry('a', 'Anna')]);
    t.toggleButton.click();
    expect(t.panel.hidden).toBe(false);
    expect(t.body.textContent).toContain('HP7 / 12');
    expect(t.body.querySelector('b')).toBeNull();
    expect(t.body.textContent).toContain('<b>x</b>');
    const rolls = [...t.body.querySelectorAll<HTMLButtonElement>('.sheet-roll')];
    rolls.find((button) => button.textContent === '+3')!.click();
    expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'check', index: 1 });
    rolls.find((button) => button.textContent === '1d4 + 4')!.click();
    // The clicked text goes with it: the GM rolls only what its own copy has there.
    expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'text', section: 0, item: 0, index: 1, text: '1d4 + 4' });
  });

  it('rolls with advantage on Shift-click and disadvantage on Alt-click, as Atlas, and both at once cancel', () => {
    const t = setup();
    t.view.receive([entry('a', 'Anna')]);
    t.toggleButton.click();
    const bonus = [...t.body.querySelectorAll<HTMLButtonElement>('.sheet-roll')].find((button) => button.textContent === '+6')!;
    bonus.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'text', section: 0, item: 0, index: 0, text: '+6', side: 'advantage' });
    bonus.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true }));
    expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'text', section: 0, item: 0, index: 0, text: '+6', side: 'disadvantage' });
    bonus.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true, altKey: true }));
    expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'text', section: 0, item: 0, index: 0, text: '+6' });
    // Damage dice hold no d20: no side changes them.
    const damage = [...t.body.querySelectorAll<HTMLButtonElement>('.sheet-roll')].find((button) => button.textContent === '1d4 + 4')!;
    damage.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'text', section: 0, item: 0, index: 1, text: '1d4 + 4' });
  });

  it('offers the roll and its sides on a right-click, and Escape closes that menu before the drawer', () => {
    const t = setup();
    t.view.receive([entry('a', 'Anna')]);
    t.toggleButton.click();
    const check = [...t.body.querySelectorAll<HTMLButtonElement>('.sheet-roll')].find((button) => button.textContent === '+3')!;
    check.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 10, clientY: 10 }));
    const entries = () => [...t.panel.querySelectorAll<HTMLButtonElement>('.sheet-roll-menu .menu-entry')];
    expect(entries().map((entry) => entry.textContent)).toEqual(['Roll', 'Roll with advantage', 'Roll with disadvantage']);
    entries()[2]!.click();
    expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'check', index: 1, side: 'disadvantage' });
    expect(entries()).toHaveLength(0);

    check.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(entries()).toHaveLength(0);
    expect(t.panel.hidden).toBe(false);

    const damage = [...t.body.querySelectorAll<HTMLButtonElement>('.sheet-roll')].find((button) => button.textContent === '1d4 + 4')!;
    damage.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
    expect(entries().map((entry) => entry.textContent)).toEqual(['Roll']);
  });

  describe("with Atlas's card to play on", () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    const PLAY: CardPlay = {
      duality: true, proficiency: { base: 1 },
      tracks: [{ key: 'hope', label: 'Hope', max: 6, counts: 'down', of: 'hope' }, { key: 'stress', label: 'Stress', max: 6, counts: 'up', of: 'stress' }],
      bonuses: [{ name: 'Old sailor', value: 2, experience: true }],
      uses: [
        { id: 'dive', name: 'Deep Dive', cost: [{ of: 'hope', amount: 3 }], gain: [] }, { id: 'breath', name: 'Breath', cost: [], gain: [{ of: 'stress', amount: 1 }] },
        { id: 'cast', name: 'Mist', cost: [], gain: [], roll: { name: 'Spellcast', bonus: 2 } }, { id: 'spear', name: 'Spear', cost: [], gain: [], damage: { dice: '1d8' } },
        { id: 'way', name: 'Wayfarer', cost: [{ of: 'stress', amount: 1 }], gain: [], experience: 2 },
      ],
    };
    const html = '<div class="atlas-statblock"><span data-connect-track="hope" class="atlas-sb-track-boxes" role="meter"></span><span data-connect-track="stress" class="atlas-sb-track-boxes" role="meter"></span>'
      + '<span data-connect-bonus="Old sailor">Old sailor +2</span><span data-connect-roll="0">+1</span><span data-connect-roll="1">d6</span><span data-connect-uses="dive breath cast spear way"></span></div>';
    const hero = (state: CardState = { marks: {} }): TokenSheet => ({
      ...entry('a', 'Anna'), state, card: { html, css: '', variables: {}, rolls: [{ formula: '+1', text: '+1', label: 'Agility' }, { formula: '1d6', text: 'd6', label: 'Oar' }], play: PLAY },
    });
    let rolls = 0;
    const played = (state?: CardState) => {
      const t = setup();
      t.view.receive([hero(state)]);
      t.toggleButton.click();
      const root = (): ShadowRoot => t.body.querySelector('.sheet-card')!.shadowRoot!;
      const bar = (): ShadowRoot => t.panel.querySelector('.sheet-bar')!.shadowRoot!;
      const seen = (selector: string): string[] => [...bar().querySelectorAll<HTMLElement>(selector)].filter((element) => !element.closest('[hidden]')).map((element) => element.textContent ?? '');
      return {
        ...t, root, seen, marked: (key: string) => root().querySelectorAll(`[data-connect-track="${key}"] .is-marked`).length,
        tap: (label: string) => root().querySelector<HTMLElement>(`[aria-label^="${label}"]`)!.click(), roll: (index: number) => root().querySelector<HTMLElement>(`[data-connect-roll="${index}"]`)!.click(),
        press: (text: string) => [...bar().querySelectorAll('button')].find((button) => button.textContent === text)!.click(),
        rolled: (hope: number, fear: number, from: object = {}) => t.view.ownRoll({ id: `r${(rolls += 1)}`, name: 'Anna', formula: '', modifier: 0, total: 0, mine: true, at: 0, from: { tokenId: 'a', ...from }, dice: [{ die: 'd12', value: hope, colorName: 'Hope' }, { die: 'd12', value: fear, colorName: 'Fear' }] } as DiceLogEntry),
      };
    };

    it("shows the hero's conditions as the map has them, and that full Stress makes them Vulnerable", () => {
      const t = played({ marks: { stress: 5 } });
      const chips = (): string[] => [...document.querySelectorAll('.sheet-condition')].map((chip) => chip.textContent ?? '');
      const at = (conditions: PlayerToken['conditions']) => t.view.receiveScene(playerScene({ tokens: { a: playerToken({ conditions }), b: playerToken({ conditions: [{ id: 'x', value: null, name: 'Asleep' }] }) } }));
      expect(document.querySelector<HTMLElement>('.sheet-conditions')!.hidden).toBe(true);
      at([{ id: 'r', value: null, name: 'Restrained' }, { id: 'f', value: 2, name: 'Frightened' }]);
      expect(chips()).toEqual(['Restrained', 'Frightened 2']);
      t.view.receiveState({ tokenId: 'a', resources: [], state: { marks: { stress: 6 } } });
      expect(chips()).toEqual(['Restrained', 'Frightened 2', 'Stress is full: you are Vulnerable']);
      // The GM marked it: said once.
      at([{ id: 'v', value: null, name: 'Vulnerable' }]);
      expect(chips()).toEqual(['Vulnerable']);
      t.view.receiveState({ tokenId: 'a', resources: [], state: { marks: { stress: 0 } } });
      at([]);
      expect([chips(), document.querySelector<HTMLElement>('.sheet-conditions')!.hidden]).toEqual([[], true]);
    });

    it('says what the GM answered about a rest, and offers the moves they allowed', () => {
      const t = played({ marks: {}, rest: { rest: 'short', moves: ['stress', 'prepare'] } });
      const state = (rest?: CardState['rest']) => t.view.receiveState({ tokenId: 'a', resources: [], state: { marks: {}, ...(rest ? { rest } : {}) } });
      state({ rest: 'short', moves: ['stress', 'prepare'], granted: true });
      expect(t.panel.querySelector('.sheet-bar')!.shadowRoot!.textContent).toContain('Your GM allows the rest. Take your moves:');
      t.press('Roll 1d4+1');
      expect(t.onPlay).toHaveBeenLastCalledWith('a', { kind: 'rest', do: 'move', at: 0 });
      state();
      state({ rest: 'short', moves: ['stress', 'prepare'] });
      state();
      expect(t.panel.querySelector('.sheet-bar')!.shadowRoot!.textContent).toContain('Your GM says: not now.');
    });

    it('says that the page is the older one where it could not read what can be done, and still rolls', () => {
      const t = setup();
      t.view.receive([{ ...entry('a', 'Anna'), card: { html, css: '', variables: {}, rolls: hero().card!.rolls, unread: true } }]);
      t.toggleButton.click();
      expect(t.body.querySelector('.sheet-older')?.textContent).toBe('This page is older than your GM\u2019s Connect. Reload it to play from this sheet.');
      t.body.querySelector('.sheet-card')!.shadowRoot!.querySelector<HTMLElement>('[data-connect-roll="0"]')!.click();
      expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'card', index: 0, text: '+1' });
      expect(played().body.querySelector('.sheet-older')).toBeNull();
    });

    it('shows a tick at once, keeps it once the GM has it, and takes it back where the GM did not', () => {
      const t = played();
      t.tap('Hope 4');
      expect(t.onPlay).toHaveBeenLastCalledWith('a', { kind: 'mark', values: { hope: 4 } });
      expect(t.marked('hope')).toBe(4);
      t.tap('Hope: one less');
      expect([t.onPlay.mock.lastCall?.[1], t.marked('hope')]).toEqual([{ kind: 'mark', values: { hope: 3 } }, 3]);
      // The answer to the first is on its way while the second is not settled yet: nothing jumps back.
      t.view.receiveState({ tokenId: 'a', resources: [], state: { marks: { hope: 4 } }, seq: 1 });
      expect(t.marked('hope')).toBe(3);
      t.view.receiveRefusal({ tokenId: 'a', refusal: { reason: 'not-held' }, seq: 2 });
      expect([t.marked('hope'), t.seen('.message')]).toEqual([4, ['The GM is on another map just now.']]);
      vi.advanceTimersByTime(5000);
      expect(t.seen('.message')).toEqual([]);
    });

    it('goes back to what it last heard where no answer comes, and says when nothing can be sent', () => {
      const t = played();
      t.tap('Hope 1');
      vi.advanceTimersByTime(4100);
      expect(t.marked('hope')).toBe(6);
      t.onPlay.mockReturnValue(null);
      t.tap('Hope 1');
      expect([t.marked('hope'), t.seen('.message')]).toEqual([6, ["That couldn't be sent. Check your connection."]]);
    });

    it("shows the GM's own changes without drawing the card anew", () => {
      const t = played();
      const card = t.body.firstElementChild;
      t.view.receiveState({ tokenId: 'a', resources: [], state: { marks: { hope: 2 } } });
      t.view.receive([hero({ marks: { hope: 1, stress: 2 } })]);
      expect([t.body.firstElementChild === card, t.marked('hope'), t.marked('stress')]).toEqual([true, 1, 2]);
    });

    it('asks for an ability once, and says at once what cannot be paid or changes nothing', () => {
      const t = played({ marks: { hope: 4 } });
      t.tap('Deep Dive');
      t.tap('Deep Dive');
      expect(t.onPlay.mock.calls.map(([, play]) => play)).toEqual([{ kind: 'use', use: 'dive' }]);
      t.view.receiveState({ tokenId: 'a', resources: [], state: { marks: { hope: 1 } }, seq: 1 });
      t.tap('Deep Dive');
      expect(t.seen('.message')).toEqual(['Not enough Hope.']);
      t.tap('Breath');
      expect(t.seen('.message')).toEqual(['Nothing to gain right now.']);
      expect(t.onPlay).toHaveBeenCalledOnce();
    });

    it('adds a switched on Experience and the side to the next check, once, and to no damage', () => {
      const t = played();
      t.tap('Old sailor');
      t.press('Advantage');
      expect(t.seen('.words')).toEqual(['Next roll: +2 Old sailor · spend a Hope']);
      t.roll(1);
      expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'card', index: 1, text: 'd6' });
      t.roll(0);
      expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'card', index: 0, text: '+1', side: 'advantage', with: { bonuses: ['Old sailor'] } });
      expect(t.seen('.words')).toEqual([]);
      t.roll(0);
      expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'card', index: 0, text: '+1' });
      // Paid for the hero's own way, with a spell.
      t.tap('Old sailor');
      t.tap('Wayfarer');
      expect(t.seen('.words')).toEqual(['Next roll: +4 Old sailor · mark a Stress']);
      t.tap('Mist');
      expect(t.onPlay.mock.lastCall?.[1]).toEqual({ kind: 'use', use: 'cast', with: { bonuses: ['Old sailor'], boost: true } });
    });

    it("does not roll with an Experience the hero can't pay for", () => {
      const t = played({ marks: { hope: 0 } });
      t.tap('Old sailor');
      t.roll(0);
      expect([t.onRoll.mock.calls.length, t.seen('.message')]).toEqual([0, ['Not enough Hope.']]);
      t.press('Clear');
      t.roll(0);
      expect(t.onRoll).toHaveBeenCalledOnce();
    });

    it('offers the Hope a roll came with, to take with one tap, while there is room for it', () => {
      const t = played({ marks: { hope: 5 } });
      t.rolled(9, 4);
      expect(t.seen('.take')).toEqual(['Gain a Hope']);
      t.press('Gain a Hope');
      expect([t.onPlay.mock.lastCall?.[1], t.marked('hope'), t.seen('.take')]).toEqual([{ kind: 'mark', values: { hope: 6 } }, 6, []]);
      t.rolled(9, 4);
      t.rolled(4, 9);
      expect(t.seen('.take')).toEqual([]);
    });

    it('keeps no Hope for later that found no room when the roll landed or since', () => {
      const t = played({ marks: { hope: 6 } });
      const hope = (value: number) => t.view.receiveState({ tokenId: 'a', resources: [], state: { marks: { hope: value } } });
      t.rolled(9, 4);
      hope(5);
      expect(t.seen('.take')).toEqual([]);
      t.rolled(9, 4);
      expect(t.seen('.take')).toEqual(['Gain a Hope']);
      hope(6);
      hope(4);
      expect(t.seen('.take')).toEqual([]);
      // Paid for the roll itself, a Hope comes back with it.
      hope(6);
      hope(5);
      t.rolled(9, 4);
      expect(t.seen('.take')).toEqual(['Gain a Hope']);
    });

    it('rolls a reaction on request, for the next roll only, and offers no Hope for it', () => {
      const t = played({ marks: { hope: 1 } });
      t.press('Reaction');
      expect([t.seen('[aria-pressed="true"]'), t.view.addedText]).toEqual([['Normal', 'Reaction'], 'reaction roll']);
      t.roll(0);
      expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'card', index: 0, text: '+1', reaction: true });
      t.rolled(9, 4, { reaction: true });
      expect([t.seen('.take'), t.seen('[aria-pressed="true"]')]).toEqual([[], ['Normal']]);
      t.roll(0);
      expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'card', index: 0, text: '+1' });
      t.rolled(9, 4);
      expect(t.seen('.take')).toEqual(['Gain a Hope']);
      // An ability's roll and the dice tray's own go the same way; pressed twice, it is off again.
      t.press('Reaction');
      t.tap('Mist');
      expect(t.onPlay.mock.lastCall?.[1]).toEqual({ kind: 'use', use: 'cast', reaction: true });
      t.press('Reaction');
      expect(t.view.rollAdded(1, null)).toBe(true);
      expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'plain', modifier: 1, reaction: true });
      t.press('Reaction');
      t.press('Reaction');
      expect(t.view.rollAdded(1, null)).toBeNull();
    });

    it('offers what a critical success brings, and its damage', () => {
      const t = played({ marks: { hope: 1, stress: 2 } });
      t.rolled(7, 7);
      expect([t.seen('.take'), t.seen('.words')]).toEqual([['Gain a Hope and clear a Stress'], ['Critical success', 'Next damage roll']]);
      t.press('Critical');
      t.tap('Spear');
      expect(t.onPlay.mock.lastCall?.[1]).toEqual({ kind: 'use', use: 'spear', critical: true });
      t.press('Gain a Hope and clear a Stress');
      expect(t.onPlay.mock.lastCall?.[1]).toEqual({ kind: 'mark', values: { hope: 2, stress: 1 } });
    });

    it("rolls the dice tray's own roll with what is switched on, and leaves it to the tray where nothing is", () => {
      const t = played();
      expect([t.view.addedText, t.view.rollAdded(1, null)]).toEqual(['', null]);
      t.tap('Old sailor');
      expect(t.view.addedText).toBe('+2 Old sailor · spend a Hope');
      expect(t.view.rollAdded(1, 'disadvantage')).toBe(true);
      expect(t.onRoll).toHaveBeenLastCalledWith('a', { kind: 'plain', modifier: 1, side: 'disadvantage', with: { bonuses: ['Old sailor'] } });
      expect(t.view.addedText).toBe('');
    });
  });

  it('switches between tokens with tabs, and closes on Escape', () => {
    const t = setup();
    t.view.receive([entry('a', 'Anna'), entry('b', 'Bram')]);
    t.toggleButton.click();
    expect(t.tabs.hidden).toBe(false);
    t.tabs.querySelectorAll<HTMLButtonElement>('.sheet-tab')[1]!.click();
    expect(t.body.querySelector('.sheet-name')?.textContent).toBe('Bram');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(t.panel.hidden).toBe(true);
  });
});
