import { describe, expect, it } from 'vitest';
import { diceFormulaOf, isCardState, isSheetPlay, type CardPlay, type SheetPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';
import { canDie } from '../../../packages/atlas-host/src/sheets/cardDeath';
import { deathOffers } from '../../../src/app/online/page/deathOffers';
import { fateSays, outcomeOf } from '../../../src/app/online/page/fate';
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
    rolls: { rollDice: (_player, dice, extras) => { rolled.push([diceFormulaOf(dice), extras]); return { shown: [] }; }, lastCheck: () => (names && rolls > 0 ? { id: `r${rolls}`, root: `r${rolls}`, hope: dice[0], fear: dice[1] } : null) } as Partial<PlayerRolls> as PlayerRolls,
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

  it('rolls Hope and Fear before everyone without bringing anyone either, and leaves the clearing to the player', () => {
    const t = table();
    expect(t.do({ kind: 'death', do: 'risk' })).toBeNull();
    expect(t.rolled).toEqual([['2d12', { abilityName: 'Risk It All', reaction: true, from: { tokenId: 't', reaction: true } }]]);
    expect(t.told).toEqual([{ path: 'art/rook.png', name: 'Rook', ring: '#aa0000', move: 'risk', hope: 9, fear: 4 }]);
    expect(t.now().death).toEqual({ move: 'risk', hope: 9, fear: 4 });
    // Nothing is said of it, nothing is cleared, and it is made once.
    expect([t.said, t.value(), deathOffers(t.now())]).toEqual([[], [6, 4], []]);
    expect(t.do({ kind: 'death', do: 'risk' })).toEqual({ reason: 'no' });
    expect(t.do({ kind: 'mark', values: { hp: 1, stress: 0 } })).toBeNull();
    expect([t.value(), t.now().death]).toEqual([[1, 0], undefined]);
    // The next last Hit Point asks anew.
    t.set({ hp: 6 });
    expect(t.now().death).toEqual({});
  });

  it('clears nothing on a critical success either', () => {
    const t = table({ dice: [2, 2], stress: 6 });
    t.do({ kind: 'death', do: 'risk' });
    expect([t.value(), t.now().death]).toEqual([[6, 6], { move: 'risk', hope: 2, fear: 2 }]);
  });

  it('rolls the Hope Die alone to avoid death, and says no more', () => {
    const t = table({ dice: [4, 1] });
    t.do({ kind: 'death', do: 'avoid' });
    expect(t.rolled[0]).toEqual(['1d12', { abilityName: 'Avoid Death', reaction: true, plain: true, from: { tokenId: 't', reaction: true } }]);
    expect(t.now().death).toEqual({ move: 'avoid', hope: 4 });
    expect([t.told[0]!.hope, t.said]).toEqual([4, []]);
    expect(deathOffers(t.now())).toEqual([{ id: 'death/avoid', label: 'Avoid Death', text: '', buttons: [] }]);
  });

  it('goes out in a blaze without a roll', () => {
    const t = table();
    expect(t.do({ kind: 'death', do: 'blaze' })).toBeNull();
    expect([t.rolled, t.now().death]).toEqual([[], { move: 'blaze' }]);
    expect(t.told[0]).toEqual({ path: 'art/rook.png', name: 'Rook', ring: '#aa0000', move: 'blaze' });
    expect(t.said).toEqual(['Ana: Blaze of Glory']);
  });

  it('deals the damage of a critical hit in a blaze, whatever is asked, until the hero has a Hit Point again', () => {
    const uses: CardPlay['uses'] = [
      { id: 'sword', name: 'Sword', cost: [], gain: [], damage: { dice: '2d8+3' }, weapon: 'Sword' }, { id: 'flame', name: 'Flame', cost: [], gain: [], damage: { dice: '1d6' } },
      { id: 'luck', name: 'Luck', cost: [], gain: [], damage: { dice: '1d6', other: true } },
    ];
    const t = table({ play: { ...PLAY, uses } });
    const roll = (use: string) => { t.rolled.length = 0; expect(t.do({ kind: 'use', use })).toBeNull(); return [t.rolled[0]![0], t.rolled[0]![1]?.from?.critical]; };
    expect(roll('sword')).toEqual(['2d8+3', undefined]);
    t.do({ kind: 'death', do: 'blaze' });
    expect([roll('sword'), roll('flame'), roll('luck')]).toEqual([['2d8+3+16[Critical]', true], ['1d6+6[Critical]', true], ['1d6', undefined]]);
    t.set({ hp: 5 });
    expect(roll('sword')).toEqual(['2d8+3', undefined]);
  });

  it('leaves the choice open where a roll was refused or told no Hope and Fear', () => {
    const t = table();
    t.rest(true);
    expect([t.do({ kind: 'death', do: 'risk' }), t.do({ kind: 'death', do: 'avoid' })]).toEqual([{ reason: 'busy' }, { reason: 'busy' }]);
    expect([t.now().death, t.told]).toEqual([{}, []]);
    const nameless = table({ names: false });
    expect(nameless.do({ kind: 'death', do: 'risk' })).toEqual({ reason: 'no' });
    expect([nameless.now().death, nameless.told]).toEqual([{}, []]);
  });

  it('takes only what a page may ask', () => {
    for (const bad of [{ do: 'live' }, { do: 'clear', hp: 1, stress: 0 }, {}]) expect(isSheetPlay({ kind: 'death', ...bad })).toBe(false);
    expect(isCardState({ marks: {}, death: { move: 'flee' } })).toBe(false);
    expect(isCardState({ marks: {}, death: { move: 'risk', hope: 13 } })).toBe(false);
  });
});

describe('what everybody reads of it', () => {
  it('says one thing, and nothing for a Hope Die alone', () => {
    const fate = { name: 'Rook', move: 'risk' as const };
    expect([outcomeOf({ ...fate, hope: 9, fear: 4 }), outcomeOf({ ...fate, hope: 4, fear: 9 }), outcomeOf({ ...fate, hope: 4, fear: 4 })]).toEqual(['stays', 'dies', 'critical']);
    expect([fateSays({ ...fate, hope: 9, fear: 4 }), fateSays({ ...fate, hope: 4, fear: 9 }), fateSays({ ...fate, hope: 4, fear: 4 })]).toEqual(['Hope', 'Fear', 'Critical Success']);
    expect([fateSays({ move: 'avoid', hope: 2 }), fateSays({ move: 'blaze' })]).toEqual(['', 'Blaze of Glory']);
  });
});
