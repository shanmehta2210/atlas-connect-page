import { describe, expect, it, vi } from 'vitest';
import { isCardState, isSheetPlay, type CardPlay, type SheetPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';
import { canRest } from '../../../packages/atlas-host/src/sheets/cardRest';
import type { RestMove } from '../../../packages/atlas-host/src/sheets/restMoves';
import { restOffers } from '../../../src/app/online/page/restOffers';
import { SheetPlays, type PlayedToken } from '../../../src/app/online/tools/SheetPlays';
import type { AskRests, RestAsked } from '../../../src/app/online/tools/SheetRests';

const ANA = { playerId: 'p1', name: 'Ana', status: 'admitted' as const };
const BO = { playerId: 'p2', name: 'Bo', status: 'admitted' as const };
const PLAY: CardPlay = {
  duality: true, tier: 2, rests: true, bonuses: [],
  tracks: [
    { key: 'hope', label: 'Hope', max: 6, counts: 'up', of: 'hope' }, { key: 'stress', label: 'Stress', max: 6, counts: 'up', of: 'stress' }, { key: 'hp', label: 'Hit Points', max: 6, counts: 'down', of: 'hp' },
    { key: 'armor', label: 'Armor', max: 3, counts: 'up', of: 'armor' }, { key: 'rests', label: 'Short Rests Remaining', max: 3, counts: 'down' },
  ],
  uses: [
    { id: 'song', name: 'Tide Song', cost: [], gain: [{ of: 'hope', amount: 1 }], limit: { id: 'song', times: 1, per: 'rest' } },
    { id: 'storm', name: 'Storm', cost: [], gain: [{ of: 'hope', amount: 1 }], limit: { id: 'storm', times: 1, per: 'long-rest' } },
  ],
};

function table(play: CardPlay = PLAY) {
  const heroes: Record<string, Record<string, { current: number; max: number }>> = {
    p1: { hope: { current: 2, max: 6 }, stress: { current: 5, max: 6 }, hp: { current: 1, max: 6 }, armor: { current: 2, max: 3 } }, p2: {},
  };
  let holds = true;
  const asked: RestAsked[][] = [];
  const hidden = vi.fn();
  let answers: Parameters<AskRests>[1] | null = null;
  const said: string[] = [];
  const rolled: string[] = [];
  const changed = vi.fn();
  const tokenOf = (playerId: string): PlayedToken => ({ tokenId: `t-${playerId}`, hero: `${playerId}.md`, play, values: heroes[playerId], viewId: 'v1', mapPath: 'a.atlasmap' });
  const plays = new SheetPlays({
    values: { holds: () => holds, write: (_view, _map, tokenId, written) => { if (!holds) return false; Object.assign(heroes[tokenId.slice(2)]!, written); return true; } },
    rollFor: (player, formula, extras) => { rolled.push(`${player.name}: ${formula} ${extras?.abilityName}`); return 4; },
    askRests: (list, given) => { asked.push([...list]); answers = given; return { hide: hidden }; },
    tokenNow: (playerId) => tokenOf(playerId), changed, notify: (text) => { said.push(text); }, now: () => 0,
  });
  const now = (playerId = 'p1') => plays.stateOf(tokenOf(playerId));
  now(); now('p2');
  return {
    plays, asked, hidden, said, rolled, changed, now, hold: (next: boolean) => { holds = next; },
    do: (play: SheetPlay, player = ANA) => { expect(isSheetPlay(play)).toBe(true); const refusal = plays.apply(player, tokenOf(player.playerId), play); expect(isCardState(now(player.playerId))).toBe(true); return refusal; },
    ask: (moves: RestMove[], rest: 'short' | 'long' = 'short', player = ANA) => plays.apply(player, tokenOf(player.playerId), { kind: 'rest', do: 'ask', rest, moves }),
    allow: () => answers!.allow(), deny: () => answers!.deny(),
    kept: (playerId = 'p1') => Object.fromEntries(Object.entries(heroes[playerId]!).map(([key, value]) => [key, value.current])),
  };
}

describe('a rest asked for on the sheet', () => {
  it('changes nothing before the GM allows it, then gives back what is once per rest and waits for each move', () => {
    const t = table();
    t.do({ kind: 'use', use: 'song' });
    t.do({ kind: 'use', use: 'storm' });
    const before = t.kept();
    expect(t.ask(['wounds', 'stress'])).toBeNull();
    expect(t.asked).toEqual([[{ player: 'Ana', rest: 'short', moves: 'Tend to Wounds, Clear Stress' }]]);
    expect([t.kept(), t.now().rest]).toEqual([before, { rest: 'short', moves: ['wounds', 'stress'] }]);
    expect(t.do({ kind: 'rest', do: 'move', at: 0 })).toEqual({ reason: 'no' });
    t.allow();
    expect(t.now()).toMatchObject({ rest: { granted: true }, used: { storm: 1 } });
    expect(t.now().used).toEqual({ storm: 1 });
    expect(t.kept().rests).toBe(2);
    expect(t.changed).toHaveBeenCalledWith('p1');
    expect(t.do({ kind: 'rest', do: 'move', at: 0 })).toBeNull();
    expect(t.do({ kind: 'rest', do: 'move', at: 0 })).toEqual({ reason: 'no' });
    expect([t.kept().hp, t.kept().stress]).toEqual([5, 5]);
    expect(t.do({ kind: 'rest', do: 'move', at: 1 })).toBeNull();
    expect(t.rolled).toEqual(['Ana: 1d4+2 Tend to Wounds', 'Ana: 1d4+2 Clear Stress']);
    expect([t.kept().stress, t.now().rest]).toEqual([1, undefined]);
  });

  it('clears everything on a long one without a roll, and all short rests are left again', () => {
    const t = table();
    t.do({ kind: 'mark', values: { rests: 0 } });
    t.do({ kind: 'use', use: 'storm' });
    t.ask(['armor', 'prepare'], 'long');
    t.allow();
    t.do({ kind: 'rest', do: 'move', at: 0 });
    t.do({ kind: 'rest', do: 'move', at: 1, together: true });
    expect(t.kept()).toMatchObject({ armor: 0, hope: 5, rests: 3 });
    expect([t.rolled, t.now().used, t.now().rest]).toEqual([[], undefined, undefined]);
    expect(t.said.slice(1)).toEqual(['Ana: Repair All Armor', 'Ana: Prepare together']);
  });

  it('is one question for everyone who asks, and one answer', () => {
    const t = table();
    t.ask(['wounds', 'wounds']);
    t.ask(['stress', 'project'], 'long', BO);
    expect(t.hidden).toHaveBeenCalledTimes(1);
    expect(t.asked.at(-1)).toEqual([{ player: 'Ana', rest: 'short', moves: 'Tend to Wounds twice' }, { player: 'Bo', rest: 'long', moves: 'Clear All Stress, Work on a Project' }]);
    t.do({ kind: 'rest', do: 'cancel' });
    expect(t.asked.at(-1)).toHaveLength(1);
    t.deny();
    expect([t.now().rest, t.now('p2').rest]).toEqual([undefined, undefined]);
    expect(t.kept('p2').rests).toBeUndefined();
    t.ask(['stress', 'stress'], 'short', BO);
    t.plays.retain(new Set(['p1']));
    expect([t.now('p2').rest, t.asked.length]).toEqual([undefined, 4]);
  });

  it('for an ally is only rolled, and a move can be left out', () => {
    const t = table();
    t.ask(['wounds', 'armor']);
    t.allow();
    t.do({ kind: 'rest', do: 'move', at: 0, ally: true });
    expect([t.kept().hp, t.rolled, t.said]).toEqual([1, ['Ana: 1d4+2 Tend to Wounds for an ally'], ['Ana: Tend to Wounds for an ally (4)']]);
    t.do({ kind: 'rest', do: 'skip', at: 1 });
    expect([t.kept().armor, t.now().rest]).toEqual([2, undefined]);
  });

  it('stays asked while the GM is on another map, and says that no short rest is left', () => {
    const t = table();
    t.hold(false);
    t.ask(['wounds', 'stress']);
    t.allow();
    expect(t.now().rest?.granted).toBeUndefined();
    expect([t.asked.length, t.said]).toEqual([2, ['Ana: open the map they are on, then allow the rest.']]);
    t.hold(true);
    t.allow();
    t.hold(false);
    expect(t.do({ kind: 'rest', do: 'move', at: 0 })).toEqual({ reason: 'not-held' });
    expect(t.rolled).toEqual([]);
    t.hold(true);
    t.do({ kind: 'mark', values: { rests: 0 } });
    t.ask(['wounds', 'stress']);
    expect(t.asked.at(-1)![0]!.noneLeft).toBe(true);
  });

  it('is read strictly, and only a hero whose wounds and Stress are counted has one', () => {
    const ask = (moves: unknown, rest: unknown = 'short') => isSheetPlay({ kind: 'rest', do: 'ask', rest, moves });
    expect([ask(['wounds', 'wounds']), ask(['wounds']), ask(['wounds', 'project']), ask(['wounds', 'project'], 'long'), ask(['wounds', 'gold']), ask(['wounds', 'stress'], 'nap')]).toEqual([true, false, false, true, false, false]);
    expect([isSheetPlay({ kind: 'rest', do: 'move', at: 2 }), isSheetPlay({ kind: 'rest', do: 'skip', at: 1 }), isSheetPlay({ kind: 'rest', do: 'sleep' })]).toEqual([false, true, false]);
    expect(isCardState({ marks: {}, rest: { rest: 'short', moves: ['wounds'] } })).toBe(false);
    expect([canRest(PLAY), canRest({ duality: true, tracks: PLAY.tracks.slice(0, 2) }), canRest({ tracks: PLAY.tracks })]).toEqual([true, false, false]);
    const t = table({ ...PLAY, rests: undefined as never });
    expect(t.ask(['wounds', 'stress'])).toEqual({ reason: 'no' });
  });

  it('stands in the bar once it is allowed, each move with its buttons', () => {
    const t = table();
    t.ask(['wounds', 'prepare']);
    expect(restOffers(PLAY, t.now())).toEqual([]);
    t.allow();
    expect(restOffers(PLAY, t.now()).map(({ id, label, text, buttons }) => [id, label, text, buttons.map((button) => button.text)])).toEqual([
      ['rest/0', 'Tend to Wounds', 'Clears 1d4+2 Hit Points (5 marked)', ['Roll 1d4+2', 'For an ally']], ['rest/1', 'Prepare', 'A Hope, or 2 together with others', ['Gain a Hope', 'Together: 2 Hope']],
    ]);
  });

  it('tells the GM when a hero marks their last Stress, once', () => {
    const t = table();
    t.do({ kind: 'mark', values: { stress: 6 } });
    t.do({ kind: 'mark', values: { hope: 3 } });
    expect(t.said).toEqual(['Ana: Stress is full, so their hero is Vulnerable.']);
  });
});
