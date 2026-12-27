import { describe, expect, it } from 'vitest';
import { isCardState, isSheetPlay, type CardPlay, type SheetPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';
import { canDie, onlyWay } from '../../../packages/atlas-host/src/sheets/cardDeath';
import { deathOffers } from '../../../src/app/online/page/deathOffers';
import { fateText, outcomeOf } from '../../../src/app/online/page/fate';
import type { PlayerRollExtras, PlayerRolls } from '../../../src/app/online/tools/DiceHost';
import { SheetPlays, type PlayedToken } from '../../../src/app/online/tools/SheetPlays';
import type { FateTold } from '../../../src/app/online/stage';

const ANA = { playerId: 'p1', name: 'Ana', status: 'admitted' as const };
const PLAY: CardPlay = {
  duality: true, tier: 2, level: 4, deaths: true, bonuses: [], uses: [],
  tracks: [{ key: 'hope', label: 'Hope', max: 6, counts: 'up', of: 'hope' }, { key: 'stress', label: 'Stress', max: 6, counts: 'up', of: 'stress' }, { key: 'hp', label: 'Hit Points', max: 6, counts: 'up', of: 'hp' }],
};

/** A hero at their last Hit Point, whose next Hope and Fear are `dice`. */
function table({ dice = [9, 4], stress = 4, play = PLAY, names = true }: { dice?: [number, number]; stress?: number; play?: CardPlay; names?: boolean } = {}) {
  const kept: Record<string, { current: number; max: number }> = { hope: { current: 1, max: 6 }, stress: { current: stress, max: 6 }, hp: { current: 6, max: 6 } };
  let holds = true;
  let busy = false;
  let rolls = 0;
  const rolled: Array<[string, PlayerRollExtras | undefined]> = [];
  const told: FateTold[] = [];
  const said: string[] = [];
  const token = (): PlayedToken => ({ tokenId: 't', hero: 'ana.md', play, values: kept, viewId: 'v', mapPath: 'm', shown: { path: 'art/rook.png', name: 'Rook', ring: '#aa0000' } });
  const plays = new SheetPlays({
    values: { holds: () => holds, write: (_view, _map, _token, written) => { if (!holds) return false; Object.assign(kept, written); return true; } },
    rollFor: (_player, formula, extras) => { if (busy) return null; rolls += 1; rolled.push([formula, extras]); return formula === '1d12' ? dice[0] : dice[0] + dice[1]; },
    rolls: { lastCheck: () => (names && rolls > 0 ? { id: `r${rolls}`, root: `r${rolls}`, hope: dice[0], fear: dice[1] } : null) } as unknown as PlayerRolls,
    notify: (text) => { said.push(text); }, tellFate: (fate) => { told.push(fate); }, now: () => 0,
  });
  const now = () => { const state = plays.stateOf(token()); expect(isCardState(state)).toBe(true); return state; };
  return {
    told, said, rolled, now, value: () => [kept.hp!.current, kept.stress!.current],
    set: (values: Record<string, number>) => { for (const [key, current] of Object.entries(values)) kept[key] = { current, max: 6 }; },
    hold: (next: boolean) => { holds = next; }, rest: (next: boolean) => { busy = next; },
    do: (asked: SheetPlay) => { expect(isSheetPlay(asked)).toBe(true); return plays.apply(ANA, token(), asked); },
  };
}

describe('a death move from the sheet', () => {
  it('is offered while every Hit Point is marked, and a slip put right asks nothing', () => {
    const t = table();
    expect(t.now().death).toEqual({});
    t.set({ hp: 5 });
    expect(t.now().death).toBeUndefined();
    expect(t.do({ kind: 'death', do: 'blaze' })).toEqual({ reason: 'no' });
    expect(t.told).toEqual([]);
    expect(canDie({ tracks: PLAY.tracks })).toBe(false);
    expect(canDie(PLAY)).toBe(true);
  });

  it('rolls Hope and Fear before everyone without bringing anyone either, and lets the player divide what is cleared', () => {
    const t = table();
    expect(t.do({ kind: 'death', do: 'risk' })).toBeNull();
    expect(t.rolled).toEqual([['2d12', { abilityName: 'Risk It All', reaction: true, from: { tokenId: 't', reaction: true } }]]);
    expect(t.told).toEqual([{ path: 'art/rook.png', name: 'Rook', ring: '#aa0000', move: 'risk', hope: 9, fear: 4 }]);
    expect(t.now().death).toEqual({ move: 'risk', hope: 9, fear: 4, left: 9 });
    expect(t.said[0]).toBe('Ana: Risk It All. Hope 9, Fear 4: they stay up and clear 9.');
    // It is made once, and no more is cleared than the Hope Die shows or than is marked.
    expect(t.do({ kind: 'death', do: 'risk' })).toEqual({ reason: 'no' });
    expect(t.do({ kind: 'death', do: 'clear', hp: 6, stress: 4 })).toEqual({ reason: 'no' });
    expect(t.do({ kind: 'death', do: 'clear', hp: 4, stress: 5 })).toEqual({ reason: 'no' });
    expect(t.value()).toEqual([6, 4]);
    expect(t.do({ kind: 'death', do: 'clear', hp: 5, stress: 4 })).toBeNull();
    expect(t.value()).toEqual([1, 0]);
    expect(t.now().death).toBeUndefined();
    // The next last Hit Point asks anew.
    t.set({ hp: 6 });
    expect(t.now().death).toEqual({});
  });

  it('clears at once where there is nothing to divide, and everything on a critical success', () => {
    const plain = table({ dice: [3, 1], stress: 0 });
    plain.do({ kind: 'death', do: 'risk' });
    expect(plain.value()).toEqual([3, 0]);
    const much = table({ dice: [12, 1], stress: 2 });
    much.do({ kind: 'death', do: 'risk' });
    expect(much.value()).toEqual([0, 0]);
    const critical = table({ dice: [2, 2], stress: 6 });
    critical.do({ kind: 'death', do: 'risk' });
    expect(critical.value()).toEqual([0, 0]);
    expect(critical.said[0]).toContain('critical success');
    expect(onlyWay(PLAY, { marks: { hp: 6, stress: 3 } }, 5)).toBeNull();
  });

  it('may clear Stress alone, and then asks for no second move', () => {
    const t = table({ dice: [4, 1], stress: 6 });
    t.do({ kind: 'death', do: 'risk' });
    expect(t.do({ kind: 'death', do: 'clear', hp: 0, stress: 4 })).toBeNull();
    expect(t.value()).toEqual([6, 2]);
    expect(t.now().death).toEqual({ move: 'risk', hope: 4, fear: 1 });
    expect(deathOffers(t.now())).toEqual([]);
  });

  it('ends the hero where Fear is higher', () => {
    const t = table({ dice: [4, 11] });
    t.do({ kind: 'death', do: 'risk' });
    expect([t.now().death, t.value()]).toEqual([{ move: 'risk', hope: 4, fear: 11 }, [6, 4]]);
    expect(t.do({ kind: 'death', do: 'clear', hp: 1, stress: 0 })).toEqual({ reason: 'no' });
    expect(deathOffers(t.now())[0]).toMatchObject({ text: 'Your hero’s story ended here.', buttons: [] });
  });

  it('leaves a scar where the Hope Die is no higher than the level, and leaves that to the table where the card has no level', () => {
    const scar = table({ dice: [4, 1] });
    scar.do({ kind: 'death', do: 'avoid' });
    expect(scar.rolled[0]).toEqual(['1d12', { abilityName: 'Avoid Death', reaction: true, plain: true, from: { tokenId: 't', reaction: true } }]);
    expect(scar.now().death).toEqual({ move: 'avoid', hope: 4, scar: true });
    expect(scar.told[0]).toMatchObject({ move: 'avoid', hope: 4, scar: true });
    const none = table({ dice: [5, 1] });
    none.do({ kind: 'death', do: 'avoid' });
    expect(none.now().death).toEqual({ move: 'avoid', hope: 5, scar: false });
    const { level: _level, ...unknown } = PLAY;
    const open = table({ dice: [5, 1], play: unknown });
    open.do({ kind: 'death', do: 'avoid' });
    expect(open.now().death).toEqual({ move: 'avoid', hope: 5 });
    expect(open.said[0]).toContain('a scar at level 5 or higher');
  });

  it('goes out in a blaze without a roll', () => {
    const t = table();
    expect(t.do({ kind: 'death', do: 'blaze' })).toBeNull();
    expect([t.rolled, t.now().death]).toEqual([[], { move: 'blaze' }]);
    expect(t.told[0]).toEqual({ path: 'art/rook.png', name: 'Rook', ring: '#aa0000', move: 'blaze' });
  });

  it('rolls nothing where the GM\u2019s map could not take it, and leaves the choice open where a roll was refused', () => {
    const t = table();
    t.hold(false);
    expect(t.do({ kind: 'death', do: 'risk' })).toEqual({ reason: 'not-held' });
    expect(t.rolled).toEqual([]);
    t.hold(true);
    t.rest(true);
    expect([t.do({ kind: 'death', do: 'risk' }), t.do({ kind: 'death', do: 'avoid' })]).toEqual([{ reason: 'busy' }, { reason: 'busy' }]);
    expect([t.now().death, t.told]).toEqual([{}, []]);
    const nameless = table({ names: false });
    expect(nameless.do({ kind: 'death', do: 'risk' })).toEqual({ reason: 'no' });
    expect([nameless.now().death, nameless.told]).toEqual([{}, []]);
  });

  it('takes only what a page may ask', () => {
    for (const bad of [{ do: 'live' }, { do: 'clear' }, { do: 'clear', hp: -1, stress: 0 }, { do: 'clear', hp: 1.5, stress: 0 }, { do: 'clear', hp: 13, stress: 0 }]) expect(isSheetPlay({ kind: 'death', ...bad })).toBe(false);
    expect(isCardState({ marks: {}, death: { move: 'flee' } })).toBe(false);
    expect(isCardState({ marks: {}, death: { move: 'risk', hope: 13 } })).toBe(false);
  });
});

describe('what everybody reads of it', () => {
  it('says what the dice mean', () => {
    const fate = { name: 'Rook', move: 'risk' as const };
    expect([outcomeOf({ ...fate, hope: 9, fear: 4 }), outcomeOf({ ...fate, hope: 4, fear: 9 }), outcomeOf({ ...fate, hope: 4, fear: 4 })]).toEqual(['stays', 'dies', 'critical']);
    expect(fateText({ ...fate, hope: 4, fear: 9 }).says).toBe('Fear is higher. This is where Rook’s story ends.');
    expect(fateText({ name: '', move: 'avoid', hope: 2, scar: true })).toEqual({ title: 'A hero falls', says: 'Alive, but unconscious. This will leave a scar.' });
    expect(fateText({ name: 'Rook', move: 'blaze' }).title).toBe('Rook: a Blaze of Glory');
  });
});
