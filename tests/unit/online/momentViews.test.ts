// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardPlay, CardState } from '../../../packages/atlas-host/src/sheets/cardPlay';
import type { DeathPlay } from '../../../packages/atlas-host/src/sheets/deathMoves';
import { cardsLast, screenTimes } from '../../../src/app/online/page/cardTimes';
import type { PlayerFate } from '../../../src/app/online/scene/sceneTypes';
import { CardsView } from '../../../online-client/cardsView.mts';
import { DeathView, DEATH_WAIT_MS, FATE_WAIT_MS, type Dying } from '../../../online-client/deathView.mts';
import { FATE_TIMES, FateView } from '../../../online-client/fateView.mts';

beforeEach(() => { vi.useFakeTimers(); document.body.replaceChildren(); });
afterEach(() => { vi.useRealTimers(); });
const make = (tag: string): HTMLElement => document.body.appendChild(document.createElement(tag));
const press = (key: string, on: EventTarget = document.body): void => { on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); };
const tap = (element: Element | null | undefined): void => (element as HTMLElement).click();

describe('a title card on the page', () => {
  const setup = () => {
    const [panel, lines] = [make('div'), make('div')];
    return { panel, lines, view: new CardsView({ panel, lines }), texts: () => [...lines.children].map((line) => line.textContent) };
  };
  const CARD = { id: 1, screens: [['The war ended.', 'Three years ago.'], ['Now.']] };

  it('brings up line after line, screen after screen, and gives the table back by itself', () => {
    const t = setup();
    t.view.update(CARD);
    expect([t.panel.hidden, t.texts()]).toEqual([false, ['The war ended.', 'Three years ago.']]);
    const [first, second] = [...t.lines.children].map((line) => Number.parseInt((line as HTMLElement).style.animationDelay, 10));
    expect(second! - first!).toBeGreaterThanOrEqual(1_800);
    // A tap does not hurry anyone.
    tap(t.panel);
    vi.advanceTimersByTime(screenTimes(CARD.screens[0]!).end + 900);
    expect(t.texts()).toEqual(['Now.']);
    vi.advanceTimersByTime(cardsLast(CARD.screens));
    expect(t.panel.hidden).toBe(true);
    // The same card, sent with every change of the scene, does not come again.
    t.view.update(CARD);
    expect(t.panel.hidden).toBe(true);
  });

  it('keeps its last screen until the GM takes it away, or the player who has read it does', () => {
    const t = setup();
    t.view.update({ ...CARD, id: 2, stays: true });
    vi.advanceTimersByTime(cardsLast(CARD.screens) * 3);
    expect([t.panel.hidden, t.texts()]).toEqual([false, ['Now.']]);
    t.view.update(undefined);
    vi.advanceTimersByTime(1_000);
    expect(t.panel.hidden).toBe(true);
    t.view.update({ id: 3, screens: [['Rest.']], stays: true });
    vi.advanceTimersByTime(60_000);
    tap(t.panel);
    vi.advanceTimersByTime(1_000);
    expect(t.panel.hidden).toBe(true);
    t.view.update({ id: 4, screens: [['Rest.']] });
    press('Escape');
    vi.advanceTimersByTime(1_000);
    expect(t.panel.hidden).toBe(true);
  });
});

describe('a death move everybody watches', () => {
  const setup = () => {
    const panel = make('div');
    const onOver = vi.fn();
    const view = new FateView({ panel, images: () => null, onOver });
    const faces = (): Array<string | null> => [...panel.querySelectorAll('.fate-face')].map((face) => face.textContent);
    return { panel, view, onOver, faces, says: () => panel.querySelector('.fate-says')?.textContent };
  };
  const RISK: PlayerFate = { id: 7, name: 'Rook', image: null, ring: '#aa0000', move: 'risk', hope: 9, fear: 11 };

  it('lets the Hope Die lie first, then the Fear Die, and says what they mean only then', () => {
    const t = setup();
    t.view.update(RISK);
    expect([t.panel.hidden, t.says(), t.view.playing]).toEqual([false, '', true]);
    vi.advanceTimersByTime(FATE_TIMES.hope);
    expect(t.panel.querySelectorAll('.lies')).toHaveLength(1);
    expect(t.faces()[0]).toBe('9');
    expect(t.panel.className).not.toContain('is-dies');
    tap(t.panel);
    vi.advanceTimersByTime(FATE_TIMES.said - FATE_TIMES.hope);
    expect([t.faces(), t.says()]).toEqual([['9', '11'], 'Fear is higher. This is where Rook’s story ends.']);
    expect(t.panel.className).toContain('is-dies');
    expect(t.onOver).not.toHaveBeenCalled();
    vi.advanceTimersByTime(FATE_TIMES.over);
    expect([t.panel.hidden, t.onOver.mock.calls.length, t.view.playing]).toEqual([true, 1, false]);
    t.view.update(RISK);
    expect(t.panel.hidden).toBe(true);
  });

  it('shows one die for avoiding death, and none for a blaze of glory', () => {
    const t = setup();
    t.view.update({ id: 8, name: 'Rook', image: null, ring: null, move: 'avoid', hope: 2, scar: true });
    vi.advanceTimersByTime(FATE_TIMES.said - (FATE_TIMES.fear - FATE_TIMES.hope));
    expect([t.faces(), t.says()]).toEqual([['2'], 'Alive, but unconscious. This will leave a scar.']);
    t.view.update({ id: 9, name: 'Rook', image: null, ring: null, move: 'blaze' });
    expect(t.faces()).toEqual([]);
    vi.advanceTimersByTime(2_000);
    tap(t.panel);
    vi.advanceTimersByTime(1_000);
    expect(t.panel.hidden).toBe(true);
  });
});

describe('the choice of a death move', () => {
  const PLAY: CardPlay = { duality: true, deaths: true, bonuses: [], uses: [], tracks: [{ key: 'stress', label: 'Stress', max: 6, counts: 'up', of: 'stress' }, { key: 'hp', label: 'HP', max: 6, counts: 'up', of: 'hp' }] };
  const dying = (death: CardState['death'], stress = 4): Dying => ({ tokenId: 't', name: 'Rook', play: PLAY, state: { marks: { hp: 6, stress }, ...(death ? { death } : {}) } });
  const setup = () => {
    const panel = make('div');
    const asked: DeathPlay[] = [];
    let busy = false;
    const view = new DeathView({ panel, ask: (_id, play) => { asked.push(play); return true; }, busy: () => busy });
    return { panel, view, asked, watch: (now: boolean) => { busy = now; }, find: (words: string) => [...panel.querySelectorAll('button')].find((button) => button.textContent?.startsWith(words)) };
  };

  it('waits a moment, so a slip put right darkens nothing', () => {
    const t = setup();
    t.view.update([dying({})]);
    expect(t.panel.hidden).toBe(true);
    vi.advanceTimersByTime(DEATH_WAIT_MS - 100);
    t.view.update([]);
    vi.advanceTimersByTime(DEATH_WAIT_MS);
    expect(t.panel.hidden).toBe(true);
  });

  it('is picked and then made, once', () => {
    const t = setup();
    t.view.update([dying({})]);
    vi.advanceTimersByTime(DEATH_WAIT_MS);
    expect([t.panel.hidden, t.panel.querySelectorAll('.death-move').length]).toEqual([false, 3]);
    tap(t.find('Risk It All'));
    expect(t.asked).toEqual([]);
    tap(t.panel.querySelector('.death-make'));
    tap(t.panel.querySelector('.death-make'));
    expect(t.asked).toEqual([{ kind: 'death', do: 'risk' }]);
  });

  it('can be put off, and opened again from the sheet', () => {
    const t = setup();
    t.view.update([dying({})]);
    vi.advanceTimersByTime(DEATH_WAIT_MS);
    tap(t.find('Not now'));
    t.view.update([dying({})]);
    expect(t.panel.hidden).toBe(true);
    t.view.open('t');
    expect(t.panel.hidden).toBe(false);
    press('Escape', t.panel);
    expect(t.panel.hidden).toBe(true);
    // A Hit Point cleared, and the last one marked again: asked anew.
    t.view.update([]);
    t.view.update([dying({})]);
    vi.advanceTimersByTime(DEATH_WAIT_MS);
    expect(t.panel.hidden).toBe(false);
  });

  it('asks how to divide only once everybody has seen the dice', () => {
    const t = setup();
    t.view.update([dying({ move: 'risk', hope: 7, fear: 2, left: 7 })]);
    vi.advanceTimersByTime(FATE_WAIT_MS - 100);
    expect(t.panel.hidden).toBe(true);
    t.watch(true);
    vi.advanceTimersByTime(8_000);
    expect(t.panel.hidden).toBe(true);
    t.watch(false);
    t.view.open();
    expect(t.panel.querySelector('.death-split')?.textContent).toBe('6 Hit Points, 1 Stress');
    const [less, more] = [...t.panel.querySelectorAll<HTMLButtonElement>('.death-step')];
    expect(more!.disabled).toBe(true);
    for (let press = 0; press < 5; press++) tap(less);
    // Never less than would leave something of it unused.
    expect([t.panel.querySelector('.death-split')?.textContent, less!.disabled]).toEqual(['3 Hit Points, 4 Stress', true]);
    tap(t.find('Clear'));
    expect(t.asked).toEqual([{ kind: 'death', do: 'clear', hp: 3, stress: 4 }]);
  });
});
