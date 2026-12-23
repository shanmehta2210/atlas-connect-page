import { describe, expect, it, vi } from 'vitest';
import type { CardPlay, SheetPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';
import { SheetPlays, type PlayedToken } from '../../../src/app/online/tools/SheetPlays';

const ANA = { playerId: 'p1', name: 'Ana', status: 'admitted' as const };
const PLAY: CardPlay = {
  duality: true, spellcast: 2, tier: 1, proficiency: { base: 1, key: 'proficiency' },
  tracks: [
    { key: 'hope', label: 'Hope', max: 6, counts: 'down', of: 'hope' }, { key: 'stress', label: 'Stress', max: 6, counts: 'up', of: 'stress' }, { key: 'hp', label: 'Hit Points', max: 5, counts: 'down', of: 'hp' },
    { key: 'proficiency', label: 'Proficiency', max: 3, counts: 'up' }, { key: 'rests', label: 'Short Rests Remaining', max: 3, counts: 'down' }, { key: 'scars', label: 'Scars', max: 3, counts: 'up', fixed: true },
  ],
  bonuses: [{ name: 'Old sailor', value: 2, experience: true }, { name: 'Lucky coin', value: 1 }],
  uses: [
    { id: 'dive', name: 'Deep Dive', cost: [{ of: 'hope', amount: 2 }], gain: [] },
    { id: 'song', name: 'Tide Song', cost: [{ of: 'stress', amount: 1 }], gain: [{ of: 'hope', amount: 1 }], limit: { id: 'song', times: 1, per: 'rest' } },
    { id: 'storm', name: 'Storm', cost: [{ of: 'hope', amount: 0, any: true }], gain: [], damage: { dice: '1d6', times: 'spent', type: 'magic' }, limit: { id: 'storm', times: 1, per: 'long-rest' } },
    { id: 'cast', name: 'Mist', cost: [], gain: [], roll: { name: 'Spellcast', bonus: 2 } }, { id: 'dodge', name: 'Undertow', cost: [], gain: [], roll: { name: 'Agility', bonus: 1, reaction: true } },
    { id: 'salve', name: 'Salve', cost: [], gain: [{ of: 'hp', amount: 0, dice: '1d4' }] },
    { id: 'spear', name: 'Spear', cost: [], gain: [], damage: { dice: '1d8+1', times: 'proficiency', type: 'physical' } },
    { id: 'way', name: 'Wayfarer', cost: [{ of: 'stress', amount: 1 }], gain: [], experience: 2 },
  ],
};

function world(options: { holds?: boolean; total?: number | null } = {}) {
  const values: Record<string, { current: number; max: number }> = {};
  let holds = options.holds ?? true;
  let now = 0;
  const rollFor = vi.fn((_player: unknown, _formula: string, _extras?: unknown): number | null => (options.total === undefined ? 7 : options.total));
  const said: string[] = [];
  const plays = new SheetPlays({
    values: { holds: () => holds, write: (_view, _map, _token, written) => { if (!holds) return false; Object.assign(values, written); return true; } },
    rollFor, notify: (message) => { said.push(message); }, now: () => now,
  });
  let map = 'a.atlasmap';
  const token = (): PlayedToken => ({ tokenId: 'hero', hero: 'Mira.md', play: PLAY, values, viewId: 'v1', mapPath: map });
  const kept = (): Record<string, number> => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.current]));
  const state = () => plays.stateOf(token());
  state();
  return {
    plays, rollFor, said, kept, state, values, token,
    do: (play: SheetPlay) => { const refusal = plays.apply(ANA, token(), play); state(); return refusal; },
    use: (use: string, more: Partial<Extract<SheetPlay, { kind: 'use' }>> = {}) => { const refusal = plays.apply(ANA, token(), { kind: 'use', use, ...more }); state(); return refusal; },
    mark: (key: string, value: number) => { const refusal = plays.apply(ANA, token(), { kind: 'mark', values: { [key]: value } }); state(); return refusal; },
    later: (ms: number) => { now += ms; }, goTo: (next: string) => { map = next; state(); }, hold: (next: boolean) => { holds = next; },
  };
}

describe('what players do on their sheets, settled on the values the GM has', () => {
  it('marks a track, never past its end, nor one players may only see or the card has not', () => {
    const w = world();
    expect(w.mark('hope', 4)).toBeNull();
    expect(w.values.hope).toEqual({ current: 4, max: 6 });
    expect(w.mark('stress', 40)).toBeNull();
    expect(w.kept()).toEqual({ hope: 4, stress: 6 });
    expect([w.mark('scars', 1), w.mark('gold', 1)]).toEqual([{ reason: 'no' }, { reason: 'no' }]);
  });

  it('pays for an ability, gains what it gives, and tells the GM what no roll shows', () => {
    const w = world();
    expect(w.use('dive')).toBeNull();
    expect(w.use('song')).toBeNull();
    expect(w.kept()).toEqual({ hope: 5, stress: 1 });
    expect(w.said).toEqual(['Ana: Deep Dive (Spend 2 Hope)', expect.stringMatching(/^Ana: Tide Song \(/)]);
    expect(w.rollFor).not.toHaveBeenCalled();
  });

  it('refuses what cannot be paid, and an ability that is used up, and changes nothing then', () => {
    const w = world();
    w.mark('hope', 1);
    expect(w.use('dive')).toEqual({ reason: 'short', of: 'hope' });
    w.use('song');
    expect(w.state().used).toEqual({ song: 1 });
    expect(w.use('song')).toEqual({ reason: 'used' });
    expect(w.kept()).toEqual({ hope: 2, stress: 1 });
    expect([w.use('nothing'), w.use('way')]).toEqual([{ reason: 'no' }, { reason: 'no' }]);
  });

  it('rolls as many dice as were paid for, or as the hero has, twice over for a critical hit', () => {
    const w = world();
    expect(w.use('storm', { amount: 3 })).toBeNull();
    expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '3d6', { abilityName: 'Storm damage' });
    expect(w.kept()).toEqual({ hope: 3 });
    w.mark('proficiency', 2);
    w.use('spear');
    expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '2d8+1', { abilityName: 'Spear damage' });
    w.use('spear', { critical: true });
    expect(w.rollFor.mock.lastCall?.[1]).toBe('2d8+1+16[Critical]');
  });

  it('adds Experiences to a roll and pays for them only once it was rolled', () => {
    const w = world();
    expect(w.plays.roll(ANA, w.token(), '+1', {}, { bonuses: ['Old sailor', 'Lucky coin', 'Unknown'] })).toBeNull();
    expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '+1+2[Old sailor]+1[Lucky coin]', {});
    expect(w.kept()).toEqual({ hope: 5 });
    expect(w.use('cast', { side: 'advantage', with: { bonuses: ['Old sailor'], boost: true } })).toBeNull();
    expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '+2+4[Old sailor]', { abilityName: 'Mist', advantage: 'advantage' });
    expect(w.kept()).toEqual({ hope: 5, stress: 1 });
    const busy = world({ total: null });
    expect(busy.plays.roll(ANA, busy.token(), '+1', {}, { bonuses: ['Old sailor'] })).toEqual({ reason: 'busy' });
    expect([busy.use('storm', { amount: 1 }), busy.use('salve'), busy.use('cast')]).toEqual([{ reason: 'busy' }, { reason: 'busy' }, { reason: 'busy' }]);
    expect([busy.kept(), busy.state().used]).toEqual([{}, undefined]);
  });

  it('says which rolls are reactions: those the card calls so, and those the player does', () => {
    const t = world();
    t.use('cast');
    t.use('cast', { reaction: true });
    t.use('dodge');
    expect(t.rollFor.mock.calls.map(([, , extras]) => (extras as { reaction?: true }).reaction)).toEqual([undefined, true, true]);
  });

  it('gives back what was rolled for it', () => {
    const w = world({ total: 3 });
    w.mark('hp', 1);
    expect(w.use('salve')).toBeNull();
    expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '1d4', { abilityName: 'Salve' });
    expect(w.kept()).toEqual({ hp: 4 });
  });

  it('rolls and pays nothing while the GM is on another map, and still rolls what costs nothing', () => {
    const w = world({ holds: false });
    expect([w.mark('hope', 1), w.use('dive'), w.use('storm', { amount: 1 }), w.plays.roll(ANA, w.token(), '+1', {}, { bonuses: ['Old sailor'] })]).toEqual(Array(4).fill({ reason: 'not-held' }));
    expect(w.rollFor).not.toHaveBeenCalled();
    expect(w.use('cast')).toBeNull();
    expect(w.rollFor).toHaveBeenCalledOnce();
  });
});

describe('abilities with a limit', () => {
  const used = () => {
    const w = world();
    w.use('song');
    w.use('storm', { amount: 1 });
    expect(w.state().used).toEqual({ song: 1, storm: 1 });
    return w;
  };

  it('come back with the rest the sheet shows: one fewer left is a short one, all of them again a long one', () => {
    const w = used();
    w.mark('rests', 2);
    expect(w.state().used).toEqual({ storm: 1 });
    w.later(60_000);
    w.use('song');
    w.mark('rests', 3);
    expect(w.state().used).toBeUndefined();
  });

  it('stay used up when a rest was marked by mistake and taken back, however many steps it took', () => {
    const w = used();
    for (const left of [2, 1, 2, 3]) {
      w.mark('rests', left);
      w.later(2000);
    }
    expect(w.state().used).toEqual({ song: 1, storm: 1 });
  });

  it('are no more given back by a count that is only put right', () => {
    const w = used();
    w.mark('rests', 1);
    w.later(60_000);
    w.use('song');
    w.mark('rests', 2);
    expect(w.state().used).toEqual({ storm: 1, song: 1 });
  });

  it("stay used up on the hero's token on another map, whatever rests are left there", () => {
    const w = used();
    w.goTo('b.atlasmap');
    expect(w.state().used).toEqual({ song: 1, storm: 1 });
    w.values.rests = { current: 1, max: 3 };
    w.goTo('a.atlasmap');
    expect(w.state().used).toEqual({ song: 1, storm: 1 });
  });

  it('can be taken back by the player, once per use, and are forgotten with the session', () => {
    const w = used();
    expect([w.do({ kind: 'again', use: 'song' }), w.do({ kind: 'again', use: 'song' }), w.do({ kind: 'again', use: 'dive' })]).toEqual([null, { reason: 'no' }, { reason: 'no' }]);
    expect(w.state().used).toEqual({ storm: 1 });
    w.plays.forget();
    expect(w.state().used).toBeUndefined();
  });
});
