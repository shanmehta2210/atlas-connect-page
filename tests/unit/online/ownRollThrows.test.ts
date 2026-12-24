import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiceDisplayView } from '../../../online-client/diceDisplayView.mts';
import type { DiceDisplay } from '@atlas-vtt/shared/dice3d';
import { DICE_DISPLAY_KEY, loadDiceDisplay, saveDiceDisplay } from '../../../src/app/online/page/diceDisplayStore';
import { OwnRollThrows, type DiceThrowModule } from '../../../src/app/online/page/ownRollThrows';
import type { DiceLogEntry } from '../../../src/app/online/tools/toolMessages';

const own = (id: string, overrides: Partial<DiceLogEntry> = {}): DiceLogEntry => ({
  id, name: 'Anna', formula: '1d20+2', dice: [{ die: 'd20', value: 17 }], modifier: 2, total: 19, mine: true, at: 0, ...overrides,
});
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function setup(display: DiceDisplay = 'full', module: Partial<DiceThrowModule> = {}) {
  const throwRoll = vi.fn<DiceThrowModule['throwRoll']>(() => true);
  const chunk: DiceThrowModule = { throwRoll, ...module };
  const load = vi.fn(() => Promise.resolve(chunk));
  const fallback = vi.fn();
  let shown = display;
  const throws = new OwnRollThrows({
    container: document.body, display: () => shown, reducedMotion: () => false, load, fallback,
  });
  return { throws, load, fallback, throwRoll: chunk.throwRoll as typeof throwRoll, setDisplay: (next: DiceDisplay): void => { shown = next; } };
}

describe("the join page's own rolls", () => {
  it('loads the 3D dice only with the first roll it throws, once', async () => {
    const t = setup();
    expect(t.load).not.toHaveBeenCalled();
    expect(t.throws.handle(own('a'))).toBe(true);
    expect(t.throws.handle(own('b'))).toBe(true);
    await flush();
    expect(t.load).toHaveBeenCalledTimes(1);
    expect(t.throwRoll.mock.calls.map(([, roll]) => roll.result.id)).toEqual(['a', 'b']);
    const [, roll] = t.throwRoll.mock.calls[0]!;
    expect(roll).toMatchObject({ style: { speed: 1 }, reduced: false, scene: { faces: [17] }, result: { total: 19, modifiers: 2 } });
    expect(t.fallback).not.toHaveBeenCalled();
  });

  it('tells of a roll once its dice lie still, not before', async () => {
    const landed = vi.fn();
    const throwRoll = vi.fn<DiceThrowModule['throwRoll']>(() => true);
    const throws = new OwnRollThrows({ container: document.body, display: () => 'full', reducedMotion: () => false, load: () => Promise.resolve({ throwRoll }), fallback: () => undefined, landed });
    throws.handle(own('a'));
    await flush();
    expect(landed).not.toHaveBeenCalled();
    throwRoll.mock.calls[0]![1].landed!();
    expect(landed).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });

  it('throws the die of a disadvantage and of an advantage with the others, in colours of their own', async () => {
    const t = setup();
    const duality = [{ die: 'd12', value: 2, color: '#ffffff', colorName: 'Hope' }, { die: 'd12', value: 8, color: '#000000', colorName: 'Fear' }];
    t.throws.handle(own('a', { formula: '1d12+1d12+1', dice: [...duality, { die: 'd6', value: 6, negative: true }], modifier: 1, total: 5, advantage: 'disadvantage' }));
    t.throws.handle(own('b', { formula: '1d12+1d12+1', dice: [...duality, { die: 'd6', value: 5 }], modifier: 1, total: 16, advantage: 'advantage' }));
    t.throws.handle(own('c', { formula: '1d20+1d4', dice: [{ die: 'd20', value: 17 }, { die: 'd4', value: 3 }], modifier: 0, total: 20, advantage: 'advantage' }));
    await flush();
    const scenes = t.throwRoll.mock.calls.map(([, roll]) => roll);
    expect(scenes.map(({ scene }) => scene.faces)).toEqual([[2, 8, 6], [2, 8, 5], [17, 3]]);
    expect(scenes.map(({ scene }) => scene.plan.map((die) => die.tint))).toEqual([['#ffffff', '#000000', '#b23a48'], ['#ffffff', '#000000', '#3c9a5f'], [undefined, undefined]]);
    // The result is the roll as it was: the die taken off is still told so.
    expect(scenes[0]!.result.rolls[2]).toMatchObject({ value: 6, negative: true });
    expect(t.fallback).not.toHaveBeenCalled();
  });

  it('throws a die rolled again as it lies now, one left out in grey, names what the roll was for, and adds up only what counts', async () => {
    const t = setup();
    const hope = { die: 'd12', color: '#ffffff', colorName: 'Hope' };
    t.throws.handle(own('a', { formula: '1d12+1d12+1', dice: [{ ...hope, value: 2, rerolled: true }, { ...hope, value: 11 }, { die: 'd12', value: 8, color: '#000000', colorName: 'Fear' }], modifier: 1, total: 20, ability: 'Agility (Second Wind)' }));
    t.throws.handle(own('b', { formula: '3d10', dice: [{ die: 'd10', value: 5 }, { die: 'd10', value: 2, dropped: true }, { die: 'd10', value: 9 }], modifier: 0, total: 14, ability: 'Great Oar damage' }));
    await flush();
    const [again, extra] = t.throwRoll.mock.calls.map(([, roll]) => roll);
    expect([again!.scene.faces, again!.title, again!.result.rolls.map(({ value }) => value)]).toEqual([[11, 8], 'Agility (Second Wind)', [11, 8]]);
    expect([extra!.scene.faces, extra!.scene.plan.map((die) => die.tint), extra!.result.rolls.map(({ value }) => value)]).toEqual([[5, 2, 9], [undefined, '#7d828a', undefined], [5, 9]]);
  });

  it('throws fast dice at double speed', async () => {
    const t = setup('fast');
    t.throws.handle(own('a'));
    await flush();
    expect(t.throwRoll.mock.calls[0]![1].style).toEqual({ speed: 2, maxWallHits: 3 });
  });

  it('leaves result cards, rolls too large to throw and partly listed rolls to the toast, and loads nothing', () => {
    const t = setup('card');
    expect(t.throws.handle(own('a'))).toBe(false);
    t.setDisplay('full');
    expect(t.throws.handle(own('b', { dice: Array.from({ length: 21 }, () => ({ die: 'd6', value: 1 })) }))).toBe(false);
    expect(t.throws.handle(own('c', { unlisted: 5 }))).toBe(false);
    expect(t.load).not.toHaveBeenCalled();
  });

  it('shows the card when the browser has no WebGL, and from then on goes straight to the card', async () => {
    const t = setup('full', { throwRoll: vi.fn(() => false) });
    expect(t.throws.handle(own('a'))).toBe(true);
    await flush();
    expect(t.fallback).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
    expect(t.throws.handle(own('b'))).toBe(false);
  });

  it('shows the card when the dice fail to load, and tries again with the next roll', async () => {
    const t = setup();
    t.load.mockRejectedValueOnce(new Error('offline'));
    t.throws.handle(own('a'));
    await flush();
    expect(t.fallback).toHaveBeenCalledTimes(1);
    expect(t.throws.handle(own('b'))).toBe(true);
    await flush();
    expect(t.load).toHaveBeenCalledTimes(2);
    expect(t.throwRoll).toHaveBeenCalledTimes(1);
  });
});

describe("the join page's roll display setting", () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('keeps the choice per browser, Dice by default, and works without storage', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
    expect(loadDiceDisplay(() => storage)).toBe('full');
    saveDiceDisplay('card', () => storage);
    expect(kept.get(DICE_DISPLAY_KEY)).toBe('card');
    expect(loadDiceDisplay(() => storage)).toBe('card');
    kept.set(DICE_DISPLAY_KEY, 'confetti');
    expect(loadDiceDisplay(() => storage)).toBe('full');
    const blocked = (): Storage => { throw new Error('SecurityError'); };
    expect(loadDiceDisplay(blocked)).toBe('full');
    expect(() => saveDiceDisplay('fast', blocked)).not.toThrow();
  });

  it("offers Atlas's three options with Atlas's hint for the chosen one", () => {
    const root = document.createElement('div');
    const changes: DiceDisplay[] = [];
    const view = new DiceDisplayView(root, 'full', (display) => changes.push(display));
    const buttons = [...root.querySelectorAll('button')];
    expect(buttons.map((button) => [button.textContent, button.getAttribute('aria-pressed')])).toEqual([
      ['Result card', 'false'], ['Fast dice', 'false'], ['Dice', 'true'],
    ]);
    buttons[0]!.click();
    expect(view.value).toBe('card');
    expect(changes).toEqual(['card']);
    expect(root.querySelector('.menu-hint')?.textContent).toBe('Every roll shows its result on a card, without dice.');
  });
});
