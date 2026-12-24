import { describe, expect, it, vi } from 'vitest';
import type { CardPlay, SheetPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';
import type { LastCheck, PlayerRolls } from '../../../src/app/online/tools/DiceHost';
import { heroNumbers } from '../../../src/connect/heroNumbers';
import type { GearDone } from '../../../src/connect/heroGear';
import { SheetPlays, type AskedGear, type PlayedToken } from '../../../src/app/online/tools/SheetPlays';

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
  it("writes in the GM's table log what a player used, under their name and with their token", () => {
    const written: unknown[] = [];
    const plays = new SheetPlays({ values: { holds: () => true, write: () => true }, log: (note) => { written.push(note); } });
    const values = { hope: { current: 3, max: 6 }, stress: { current: 0, max: 6 } };
    const { token } = world();
    const use = PLAY.uses.find(({ cost, roll, damage, gain }) => cost.length > 0 && !roll && !damage && gain.length === 0)!;
    expect(plays.apply(ANA, { ...token(), values }, { kind: 'use', use: use.id })).toBeNull();
    expect(written).toEqual([{ name: ANA.name, text: expect.stringContaining(use.name), tokenId: 'hero', mapPath: 'a.atlasmap' }]);
    expect((written[0] as { text: string }).text.startsWith(ANA.name)).toBe(false);
  });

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
    // Never more dice than there was Hope to pay for them.
    const rich = world();
    rich.use('storm', { amount: 1000 });
    expect(rich.rollFor.mock.calls.at(-1)?.[1]).toMatch(/^[1-6]d6$/);
    expect(w.use('storm', { amount: 3 })).toBeNull();
    expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '3d6', { abilityName: 'Storm damage', plain: true, from: { tokenId: 'hero', use: 'storm' } });
    expect(w.kept()).toEqual({ hope: 3 });
    w.mark('proficiency', 2);
    w.use('spear');
    expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '2d8+1', { abilityName: 'Spear damage', plain: true, from: { tokenId: 'hero', use: 'spear' } });
    w.use('spear', { critical: true });
    expect(w.rollFor.mock.lastCall?.[1]).toBe('2d8+1+16[Critical]');
  });

  it('adds Experiences to a roll and pays for them only once it was rolled', () => {
    const w = world();
    expect(w.plays.roll(ANA, w.token(), '+1', {}, { bonuses: ['Old sailor', 'Lucky coin', 'Unknown'] })).toBeNull();
    expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '+1+2[Old sailor]+1[Lucky coin]', { from: { tokenId: 'hero', experience: true } });
    expect(w.kept()).toEqual({ hope: 5 });
    expect(w.use('cast', { side: 'advantage', with: { bonuses: ['Old sailor'], boost: true } })).toBeNull();
    expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '+2+4[Old sailor]', { abilityName: 'Mist', advantage: 'advantage', from: { tokenId: 'hero', use: 'cast', experience: true } });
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
    expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '1d4', { abilityName: 'Salve', plain: true, from: { tokenId: 'hero', use: 'salve' } });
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

describe('abilities that look at dice', () => {
  const DICE: CardPlay = {
    ...PLAY,
    keeps: [
      { id: 'shell', name: 'Lucky Shell', as: 'number', label: 'Your number', least: 1, most: 12 }, { id: 'wave', name: 'Wave', as: 'die', label: 'Wave Die', least: 4, most: 20, start: 4 },
      { id: 'pearls', name: 'Pearls', as: 'count', label: 'Tokens', least: 0, most: 20, start: 0 },
    ],
    uses: [
      { id: 'wave', name: 'Wave', cost: [{ of: 'stress', amount: 1 }], gain: [], chain: true, keep: 'wave', damage: { dice: '1d4' }, when: { after: 'damage', melee: true } },
      { id: 'spin', name: 'Spin', cost: [{ of: 'hope', amount: 2 }], gain: [], again: { of: 'either' }, when: { after: 'duality' } },
      { id: 'dread', name: 'Dread', cost: [{ of: 'stress', amount: 1 }], gain: [], next: { fear: true }, when: { after: 'attack' } },
      { id: 'whet', name: 'Whet', cost: [{ of: 'stress', amount: 1 }], gain: [], next: { die: 12 }, weapon: 'Oar', when: { after: 'attack' } },
      { id: 'calm', name: 'Calm', cost: [], gain: [{ of: 'hope', amount: 1 }], calms: true, limit: { id: 'calm', times: 1, per: 'rest' }, when: { after: 'duality', came: 'fear' } },
      { id: 'oar', name: 'Oar', cost: [], gain: [], weapon: 'Oar', damage: { dice: '1d8', rules: { tells: { shows: 'most', text: 'The target is wet.' } } } },
      { id: 'net', name: 'Net', cost: [], gain: [], weapon: 'Net', damage: { dice: '1d4' } },
    ],
  };
  const table = (kept = heroNumbers()) => {
    const values: Record<string, { current: number; max: number }> = {};
    const said: string[] = [];
    let check: LastCheck | null = { id: 'r1', root: 'r1', hope: 3, fear: 9 };
    const rolls = {
      rollDice: vi.fn<PlayerRolls['rollDice']>(() => ({ shown: [{ value: 8, max: 8 }] })), rollChain: vi.fn<PlayerRolls['rollChain']>(() => 9), rollAgain: vi.fn<PlayerRolls['rollAgain']>(() => 'done'),
      lastCheck: vi.fn<PlayerRolls['lastCheck']>(() => check), calm: vi.fn<PlayerRolls['calm']>(() => true),
    };
    const plays = new SheetPlays({ values: { holds: () => true, write: (_view, _map, _token, written) => { Object.assign(values, written); return true; } }, rollFor: () => 7, rolls, kept, notify: (message) => { said.push(message); } });
    const token = (): PlayedToken => ({ tokenId: 'hero', hero: 'Mira.md', play: DICE, values, viewId: 'v1', mapPath: 'a.atlasmap' });
    return {
      plays, rolls, said, kept, state: () => plays.stateOf(token()), marks: () => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.current])),
      do: (play: SheetPlay) => plays.apply(ANA, token(), play), use: (use: string, more: Partial<Extract<SheetPlay, { kind: 'use' }>> = {}) => plays.apply(ANA, token(), { kind: 'use', use, ...more }),
      checks: (next: LastCheck | null) => { check = next; },
    };
  };

  it("keep a number for the hero, told the GM where it is a choice of the hero's", () => {
    const t = table();
    expect(t.do({ kind: 'keep', keep: 'shell', value: 7 })).toBeNull();
    t.do({ kind: 'keep', keep: 'shell', value: 7 });
    t.do({ kind: 'keep', keep: 'wave', value: 6 });
    t.do({ kind: 'keep', keep: 'pearls', value: 3 });
    expect(t.said).toEqual(['Ana: Lucky Shell, Your number 7', 'Ana: Wave, Wave Die d6']);
    expect(t.state().kept).toEqual({ shell: 7, wave: 6, pearls: 3 });
    expect([t.do({ kind: 'keep', keep: 'shell', value: 13 }), t.do({ kind: 'keep', keep: 'wave', value: 7 }), t.do({ kind: 'keep', keep: 'gone', value: 1 })]).toEqual([{ reason: 'no' }, { reason: 'no' }, { reason: 'no' }]);
    // A number of an ability the hero no longer has, or that no longer fits, is not told.
    t.kept.set('Mira.md', 'old', 4);
    t.kept.set('Mira.md', 'shell', 40);
    expect(t.state().kept).toEqual({ wave: 6, pearls: 3 });
    t.plays.forget();
    expect(t.state().kept).toEqual({ wave: 6, pearls: 3 });
  });

  it('roll a die on and on at the size the hero keeps, and pay once', () => {
    const t = table();
    t.do({ kind: 'keep', keep: 'wave', value: 8 });
    expect(t.use('wave')).toBeNull();
    expect(t.rolls.rollChain).toHaveBeenLastCalledWith(ANA, 8, { abilityName: 'Wave damage', plain: true, from: { tokenId: 'hero', use: 'wave' } });
    expect(t.marks()).toEqual({ stress: 1 });
  });

  it('roll dice again, and cost nothing where there is no roll to change', () => {
    const t = table();
    expect(t.use('spin', { roll: 'r1', dice: [1] })).toBeNull();
    expect(t.rolls.rollAgain).toHaveBeenLastCalledWith(ANA, { of: 'either', roll: 'r1', dice: [1] }, { abilityName: 'Spin', from: { tokenId: 'hero', use: 'spin' } });
    expect(t.marks()).toEqual({ hope: 4 });
    t.rolls.rollAgain.mockReturnValueOnce('none').mockReturnValueOnce('busy');
    expect([t.use('spin'), t.use('spin'), t.marks()]).toEqual([{ reason: 'no-roll' }, { reason: 'busy' }, { hope: 4 }]);
  });

  it("add the last roll's Fear Die to the next damage once, and not to that of a later roll", () => {
    const t = table();
    expect(t.use('dread')).toBeNull();
    expect(t.said).toEqual(['Ana: Dread (Mark a Stress \u00b7 Fear Die to the next damage)']);
    expect(t.state().next).toEqual({ fear: 9 });
    t.use('net');
    expect(t.rolls.rollDice.mock.lastCall?.[1]).toMatchObject({ sides: 4, added: [{ value: 9, name: 'Fear Die' }] });
    expect(t.state().next).toBeUndefined();
    t.use('dread');
    // The same roll with a die of it rolled again is still that roll.
    t.checks({ id: 'r2', root: 'r1', hope: 3, fear: 2 });
    expect(t.state().next).toEqual({ fear: 9 });
    t.checks({ id: 'r3', root: 'r3', hope: 5, fear: 5 });
    expect(t.state().next).toBeUndefined();
    t.checks(null);
    expect(t.use('dread')).toEqual({ reason: 'no-roll' });
  });

  it("make the weapon's dice bigger for one attack, paid for before it or after", () => {
    const t = table();
    t.use('whet');
    t.use('net');
    expect(t.rolls.rollDice.mock.lastCall?.[1]).toMatchObject({ sides: 4 });
    t.checks({ id: 'r2', root: 'r2', hope: 9, fear: 1 });
    t.use('oar');
    expect([t.rolls.rollDice.mock.lastCall?.[1].sides, t.state().next]).toEqual([12, undefined]);
    t.use('whet');
    for (const id of ['r3', 'r4']) {
      t.checks({ id, root: id, hope: 9, fear: 1 });
      t.state();
    }
    expect(t.state().next).toBeUndefined();
  });

  it("tell the GM what a weapon's dice do to the target", () => {
    const t = table();
    t.use('oar');
    expect(t.said).toEqual(['Ana: Oar. The target is wet.']);
    t.rolls.rollDice.mockReturnValueOnce({ shown: [{ value: 7, max: 8 }] });
    t.use('oar');
    expect(t.said).toHaveLength(1);
  });

  it('take the Fear of a roll from the GM only where it came with one, and use up no limit otherwise', () => {
    const t = table();
    t.do({ kind: 'mark', values: { hope: 2 } });
    t.rolls.calm.mockReturnValueOnce(false);
    expect([t.use('calm'), t.state().used]).toEqual([{ reason: 'no-roll' }, undefined]);
    expect([t.use('calm'), t.marks(), t.state().used]).toEqual([null, { hope: 3 }, { calm: 1 }]);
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

describe('a hero\u2019s gear', () => {
  const GEAR: CardPlay = {
    ...PLAY, tracks: [...PLAY.tracks, { key: 'armor', label: 'Armor', max: 4, counts: 'down', of: 'armor' }],
    gear: [
      { id: 'on-suit', name: 'Diving Suit', kind: 'armor', worn: true }, { id: 'in-skin', name: 'Oilskin', kind: 'armor' }, { id: 'in-hook', name: 'Boat Hook', kind: 'weapon' }, { id: 'in-rope', name: 'Rope', kind: 'item' },
      { id: 'in-tonic', name: 'Brine Tonic', kind: 'item', count: 2, ways: [[{ id: 'tonic', name: 'Brine Tonic', cost: [], gain: [{ of: 'stress', amount: 0, dice: '1d4' }] }]] },
      { id: 'in-draught', name: 'Swift Draught', kind: 'item', ways: [], boons: [{ to: 'agility', value: 1, until: 'roll' }] },
      { id: 'in-tar', name: 'Tar', kind: 'item', ways: [], boons: [{ to: 'damage', die: '1d6', until: 'roll' }, { to: 'strength', value: 2, until: 'rest' }] },
      { id: 'in-pitch', name: 'Pitch', kind: 'item', ways: [[{ id: 'pitch', name: 'Pitch', cost: [{ of: 'hope', amount: 0, any: true }], gain: [{ of: 'armor', amount: 0, same: true }] }]] },
    ],
  };
  const gearWorld = (total?: number | null) => {
    const w = world(total === undefined ? {} : { total });
    const uses = GEAR.uses.map((use) => (use.id === 'dodge' ? { ...use, roll: { ...use.roll!, trait: 'agility' as const } } : use));
    const token = (): PlayedToken => ({ ...w.token(), play: { ...GEAR, uses } });
    w.plays.stateOf(token());
    const ask = (asked: { do: AskedGear['do']; item: string; danger?: true; way?: number; amount?: number }, done: Partial<GearDone> = {}) => {
      const play = { kind: 'gear', ...asked } as AskedGear;
      return w.plays.mayGear(token(), play) ?? w.plays.geared(ANA, token(), play, { thing: {} as never, ...done });
    };
    return { ...w, token, ask, state: () => w.plays.stateOf(token()) };
  };

  it('refuses what is not there, not of that kind, or cannot be paid', () => {
    const w = gearWorld();
    expect(w.ask({ do: 'wear', item: 'on-suit' })).toEqual({ reason: 'no' });
    expect(w.ask({ do: 'stow', item: 'in-skin' })).toEqual({ reason: 'no' });
    expect(w.ask({ do: 'spend', item: 'in-rope' })).toEqual({ reason: 'no' });
    expect(w.ask({ do: 'spend', item: 'in-tonic', way: 3 })).toEqual({ reason: 'no' });
    w.hold(false);
    expect(w.ask({ do: 'wear', item: 'in-hook' })).toEqual({ reason: 'not-held' });
    expect(w.said).toEqual([]);
  });

  it('marks a Stress for a weapon taken in danger, and none otherwise', () => {
    const w = gearWorld();
    expect(w.ask({ do: 'wear', item: 'in-hook' })).toBeNull();
    expect(w.kept().stress ?? 0).toBe(0);
    expect(w.ask({ do: 'wear', item: 'in-hook', danger: true })).toBeNull();
    expect(w.kept().stress).toBe(1);
    expect(w.said.at(-1)).toBe('Ana: equipped Boat Hook');
    w.plays.apply(ANA, w.token(), { kind: 'mark', values: { stress: 6 } });
    expect(w.ask({ do: 'wear', item: 'in-hook', danger: true })).toEqual({ reason: 'short', of: 'stress' });
  });

  it('keeps the slots marked on an armor for when it is put on again', () => {
    const w = gearWorld();
    w.values.armor = { current: 1, max: 4 };
    const swap = (before: number, after: number, off: string, on: string) => w.ask({ do: 'wear', item: 'in-skin' }, { armor: { key: 'armor', counts: 'down', before, after, off, on } });
    swap(4, 2, 'diving suit', 'oilskin');
    expect(w.values.armor).toEqual({ current: 2, max: 2 });
    w.values.armor = { current: 1, max: 2 };
    swap(2, 4, 'oilskin', 'diving suit');
    expect(w.values.armor).toEqual({ current: 1, max: 4 });
    swap(4, 2, 'diving suit', 'oilskin');
    expect(w.values.armor).toEqual({ current: 1, max: 2 });
  });

  it('uses a thing up: rolls its die, clears that much, and says how many are left', () => {
    const w = gearWorld(3);
    w.plays.apply(ANA, w.token(), { kind: 'mark', values: { stress: 5 } });
    expect(w.ask({ do: 'spend', item: 'in-tonic' }, { left: 1 })).toBeNull();
    expect(w.rollFor).toHaveBeenCalledWith(ANA, expect.stringContaining('1d4'), expect.anything());
    expect(w.kept().stress).toBe(2);
    expect(w.said.at(-1)).toMatch(/^Ana: used up Brine Tonic \(1 left\)/);
  });

  it('refuses, for the thing to go back, where its die could not be rolled', () => {
    const w = gearWorld(null);
    w.plays.apply(ANA, w.token(), { kind: 'mark', values: { stress: 5 } });
    expect(w.ask({ do: 'spend', item: 'in-tonic' }, { left: 1 })).toEqual({ reason: 'busy' });
    expect(w.kept().stress).toBe(5);
  });

  it('takes as much as the player says, no more than there is', () => {
    const w = gearWorld();
    w.values.armor = { current: 1, max: 4 };
    w.plays.apply(ANA, w.token(), { kind: 'mark', values: { hope: 5 } });
    expect(w.ask({ do: 'spend', item: 'in-pitch', amount: 40 })).toBeNull();
    expect(w.kept()).toMatchObject({ hope: 2, armor: 4 });
  });

  it('adds a bonus for the next roll once, one until a rest until then, and drops one on request', () => {
    const w = gearWorld();
    w.ask({ do: 'spend', item: 'in-draught' });
    w.ask({ do: 'spend', item: 'in-tar' });
    expect(w.state().boons?.map(({ name, to }) => `${name} ${to}`)).toEqual(['Swift Draught agility', 'Tar damage', 'Tar strength']);
    expect([w.plays.hasBoon(w.token(), 'agility'), w.plays.hasBoon(w.token(), 'finesse')]).toEqual([true, false]);
    w.plays.apply(ANA, w.token(), { kind: 'use', use: 'dodge' });
    expect(w.rollFor.mock.lastCall?.[1]).toContain('+1[Swift Draught]');
    expect(w.state().boons?.map(({ to }) => to)).toEqual(['damage', 'strength']);
    const strength = w.state().boons!.find(({ to }) => to === 'strength')!;
    expect(w.plays.apply(ANA, w.token(), { kind: 'drop', boon: strength.id })).toBeNull();
    expect(w.plays.apply(ANA, w.token(), { kind: 'drop', boon: strength.id })).toEqual({ reason: 'no' });
    expect(w.state().boons?.map(({ to }) => to)).toEqual(['damage']);
  });
});
