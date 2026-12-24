// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { gearList, makeRoom, type GearNow } from '../../../online-client/cardGear.mts';
import { isCardPlay, isSheetPlay, type CardItem, type CardPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';

const item = (id: string, name: string, more: Partial<CardItem> = {}): CardItem => ({ id, name, kind: 'item', ...more });
const HOOK = item('in-hook', 'Boat Hook', { kind: 'weapon', hand: 'both', about: 'Strength / Melee' });
const GEAR: CardItem[] = [
  item('on-harpoon', 'Harpoon', { kind: 'weapon', worn: true, hand: 'primary' }), item('on-plank', 'Hull Plank', { kind: 'weapon', worn: true, hand: 'secondary' }), item('on-suit', 'Diving Suit', { kind: 'armor', worn: true }),
  HOOK, item('in-skin', 'Oilskin', { kind: 'armor' }),
  item('in-tonic', 'Brine Tonic', { count: 2, says: 'Clear 1 Stress or 1 Hope.', ways: [[{ id: 'a', name: 'Brine Tonic', cost: [], gain: [{ of: 'stress', amount: 1 }] }], [{ id: 'b', name: 'Brine Tonic', cost: [{ of: 'hope', amount: 0, any: true }], gain: [{ of: 'stress', amount: 0, same: true }] }]] }),
  item('in-rope', 'Rope'),
];
const PLAY: CardPlay = { duality: true, bonuses: [], uses: [], gear: GEAR, tracks: [{ key: 'hope', label: 'Hope', max: 6, counts: 'down', of: 'hope' }, { key: 'stress', label: 'Stress', max: 6, counts: 'up', of: 'stress' }] };

function setup(live = true, gear = GEAR) {
  const root = document.createElement('div');
  root.innerHTML = '<div><p>Before</p><div data-connect-gear="">Table</div><div data-connect-gear="">Other table</div></div>';
  const actions = { wear: vi.fn(), stow: vi.fn(), spend: vi.fn() };
  const list = gearList(root, { ...PLAY, gear }, live ? actions : null);
  const show = (now: Partial<GearNow> = {}): void => list?.({ state: { marks: { hope: 3, stress: 4 } }, changing: null, ...now });
  show();
  const button = (label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((one) => one.getAttribute('aria-label') === label || (one.textContent === label && !one.closest('[hidden]')))!;
  return { root, actions, show, button, list };
}

describe('the list of a hero\u2019s gear', () => {
  it('stands in place of the card\u2019s tables, what is on apart from the pack', () => {
    const t = setup();
    expect(t.root.textContent).not.toContain('able');
    expect([...t.root.querySelectorAll('.connect-things')].map((box) => [...box.querySelectorAll('.connect-thing-name')].map((name) => name.textContent))).toEqual([['Harpoon', 'Hull Plank', 'Diving Suit'], ['Boat Hook', 'Oilskin', 'Brine Tonic \u00d72', 'Rope']]);
    expect(t.button('Use: Rope')).toBeUndefined();
    expect(setup(false).root.querySelectorAll('button')).toHaveLength(0);
    expect(setup(true, []).list).toBeNull();
  });

  it('puts away at once, and asks before anything goes on', () => {
    const t = setup();
    t.button('Unequip: Harpoon').click();
    expect(t.actions.stow).toHaveBeenCalledWith(GEAR[0]);
    t.button('Equip: Boat Hook').click();
    expect(t.actions.wear).not.toHaveBeenCalled();
    expect([...t.root.querySelectorAll('.connect-toggle')].map((one) => [one.textContent, one.getAttribute('aria-pressed')])).toEqual([['Harpoon', 'true'], ['Hull Plank', 'true'], ['In danger: mark a Stress', 'false']]);
    t.button('Hull Plank').click();
    t.button('In danger: mark a Stress').click();
    t.root.querySelector<HTMLButtonElement>('.connect-ask:not([hidden]) .is-yes')!.click();
    expect(t.actions.wear).toHaveBeenCalledWith(HOOK, ['on-harpoon'], true);
  });

  it('asks before something is used up, one question at a time, with a way for each choice', () => {
    const t = setup();
    t.button('Equip: Oilskin').click();
    t.button('Use: Brine Tonic').click();
    expect(t.root.querySelectorAll('.connect-ask:not([hidden])')).toHaveLength(1);
    t.button('One more').click();
    t.button('One more').click();
    expect(t.button('One more').disabled).toBe(true);
    t.button('Cancel').click();
    expect(t.root.querySelectorAll('.connect-ask:not([hidden])')).toHaveLength(0);
    expect(t.actions.spend).not.toHaveBeenCalled();
    t.button('Use: Brine Tonic').click();
    t.root.querySelectorAll<HTMLButtonElement>('.connect-ask:not([hidden]) .is-yes')[1]!.click();
    expect(t.actions.spend).toHaveBeenCalledWith(GEAR[5], 1, 3);
  });

  it('rests while a change is on its way', () => {
    const t = setup();
    t.show({ changing: 'in-hook' });
    t.button('Unequip: Harpoon').click();
    expect(t.actions.stow).not.toHaveBeenCalled();
    expect(t.button('Equip: Boat Hook').getAttribute('aria-busy')).toBe('true');
  });

  it('knows which weapons make room for another', () => {
    const [primary, secondary] = GEAR as [CardItem, CardItem];
    expect([makeRoom([primary, secondary], 'both'), makeRoom([primary, secondary], 'primary'), makeRoom([primary, secondary], 'secondary'), makeRoom([primary], 'secondary'), makeRoom([HOOK], 'secondary')])
      .toEqual([['on-harpoon', 'on-plank'], ['on-harpoon'], ['on-plank'], [], ['in-hook']]);
    expect([makeRoom([item('x', 'X')], undefined), makeRoom([item('x', 'X'), item('y', 'Y')], undefined)]).toEqual([['x'], []]);
  });
});

describe('messages about gear', () => {
  it('take only what is well-formed', () => {
    for (const good of [{ do: 'wear', item: 'a' }, { do: 'wear', item: 'a', away: ['b'], danger: true }, { do: 'stow', item: 'a' }, { do: 'spend', item: 'a', way: 1, amount: 2 }]) expect(isSheetPlay({ kind: 'gear', ...good })).toBe(true);
    for (const bad of [{ do: 'give', item: 'a', cells: ['x'] }, { do: 'wear' }, { do: 'wear', item: 3 }, { do: 'wear', item: 'a', away: 'b' }, { do: 'wear', item: 'a', away: [1] }, { do: 'wear', item: 'a', away: Array(500).fill('b') }, { do: 'spend', item: 'a', way: -1 }, { do: 'spend', item: 'a', amount: 1e9 }, { do: 'spend', item: 'x'.repeat(5000) }]) expect([bad, isSheetPlay({ kind: 'gear', ...bad })]).toEqual([bad, false]);
    expect(isSheetPlay({ kind: 'drop', boon: 'boon-1' })).toBe(true);
    expect(isSheetPlay({ kind: 'drop', boon: {} })).toBe(false);
    expect(isCardPlay(PLAY)).toBe(true);
    expect(isCardPlay({ ...PLAY, gear: [{ id: 'a', name: 'A', kind: 'spell' }] })).toBe(false);
    expect(isCardPlay({ ...PLAY, gear: Array(400).fill(GEAR[0]) })).toBe(false);
  });
});
