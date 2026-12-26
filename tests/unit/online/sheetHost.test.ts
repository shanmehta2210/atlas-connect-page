import { describe, expect, it, vi } from 'vitest';
import type { SessionHandler, SessionPlayer } from '../../../src/app/online/GmSession';
import { TokenControl } from '../../../src/app/online/control/TokenControl';
import type { ControlMessage } from '../../../src/app/online/protocol';
import type { GearChange, GearDone } from '../../../src/connect/heroGear';
import { SheetHost } from '../../../src/app/online/tools/SheetHost';
import type { CardPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';
import type { SheetCard } from '../../../packages/atlas-host/src/sheets/sheetCards';

const ANA: SessionPlayer = { playerId: 'p1', name: 'Ana', status: 'admitted' };
const BEN: SessionPlayer = { playerId: 'p2', name: 'Ben', status: 'admitted' };
const HP = { key: 'hp', name: 'HP', field: 'hp', direction: 'drains' as const, color: '#22c55e', visibleToPlayers: false };

function world(readCard?: (token: { name?: unknown }) => SheetCard | null | undefined, actionText = '+5 to hit. Hit: 1d8 + 3.', keeps = false, changeGear?: (token: { name?: unknown }, change: GearChange) => Promise<GearDone | null>) {
  const sent: Array<[string, ControlMessage]> = [];
  let handler: SessionHandler | null = null;
  const tokens: Record<string, unknown> = {
    hero: { id: 'hero', kind: 'character', x: 0, y: 0, imagePath: 'a.png', name: 'Anna', statblockPath: 'Anna.md', resources: { hp: { current: 7, max: 12 } } },
    ogre: { id: 'ogre', kind: 'character', x: 0, y: 0, imagePath: 'b.png', name: 'Ogre', statblockPath: 'Ogre.md', resources: { hp: { current: 50, max: 59 } } },
  };
  const shown: Record<string, unknown> = { hero: {}, ogre: {} };
  const live: Array<(sceneId: string, snapshot: unknown) => void> = [];
  const slotListeners: Array<(change: never) => void> = [];
  const control = new TokenControl();
  const rollFor = vi.fn((): number | null => 11);
  // As the GM's map takes a value: the token is another one after it, and everyone watching the map hears of it.
  const set = (tokenId: string, values: Record<string, { current: number; max: number }>): void => {
    const token = tokens[tokenId] as { resources?: object };
    tokens[tokenId] = { ...token, resources: { ...token.resources, ...values } };
    for (const listener of live) listener('s1', { objects: { tokens } });
  };
  const host = new SheetHost({
    session: {
      use: (h: SessionHandler) => { handler = h; return () => { handler = null; }; },
      send: (playerId: string, message: ControlMessage) => { sent.push([playerId, message]); },
      getPlayers: () => [ANA, BEN],
    } as never,
    control,
    projection: {
      slotOf: () => ({ sceneId: 's1', lastSent: { tokens: shown }, mapPath: 'm.atlasmap', tab: { viewId: 'v1' } }),
      shownSnapshot: () => ({ objects: { tokens } }),
      audience: () => ['p1', 'p2'],
      onSlotChange: (listener: (change: never) => void) => { slotListeners.push(listener); return () => undefined; },
      watchLive: (listener: (sceneId: string, snapshot: unknown) => void) => { live.push(listener); return () => undefined; },
    } as never,
    resources: () => [HP],
    readStatblock: (token) => ({ name: token.name, ac: 16, stats: [10, 14, 10, 10, 10, 10], actions: [{ name: 'Sword', desc: actionText }] }),
    ...(readCard ? { readCard } : {}),
    ...(keeps ? { values: { holds: () => true, write: (_view: string, _map: string, tokenId: string, values: Record<string, { current: number; max: number }>) => { set(tokenId, values); return true; } } } : {}),
    rollFor,
    ...(changeGear ? { changeGear: changeGear as never } : {}),
  });
  host.start();
  const sheetsFor = (playerId: string) => sent.filter(([to, message]) => to === playerId && message.type === 'token-sheets')
    .map(([, message]) => (message as Extract<ControlMessage, { type: 'token-sheets' }>).entries);
  const project = async (): Promise<void> => {
    for (const listener of slotListeners) listener({ kind: 'projected', slot: { sceneId: 's1' } } as never);
    await Promise.resolve();
  };
  return { host, control, sent, tokens, shown, sheetsFor, project, rollFor, set, handler: () => handler! };
}

const PLAY: CardPlay = {
  duality: true, tracks: [{ key: 'hope', label: 'Hope', max: 6, counts: 'down', of: 'hope' }], bonuses: [{ name: 'Old sailor', value: 2, experience: true }],
  uses: [{ id: 'dive', name: 'Deep Dive', cost: [{ of: 'hope', amount: 4 }], gain: [] }],
};
const HERO: SheetCard = { html: '<div class="atlas-statblock"><a data-connect-roll="0">+1</a><a data-connect-roll="1">d6</a><a data-connect-roll="2">+2</a></div>', css: '', variables: {}, rolls: [{ formula: '+1', text: '+1', label: 'Agility' }, { formula: '1d6', text: 'd6', label: 'Oar' }, { formula: '+2', text: '+2', label: 'KNO' }], play: PLAY };

describe('players\' own sheets', () => {
  it('sends a player only the sheets of the tokens they control, with exact numbers', () => {
    const w = world();
    w.control.set('hero', 'p1', true);
    const [ana] = w.sheetsFor('p1');
    expect(ana).toEqual([expect.objectContaining({ tokenId: 'hero', name: 'Anna', resources: [{ name: 'HP', current: 7, max: 12, color: '#22c55e' }] })]);
    expect(ana?.[0]?.sheet).toMatchObject({ name: 'Anna', ac: '16' });
    expect(w.sheetsFor('p2')).toEqual([]);
    expect(JSON.stringify(w.sent)).not.toContain('Ogre');
  });

  it('sends again only when something on them changed, and an empty list once control is taken', async () => {
    const w = world();
    w.control.set('hero', 'p1', true);
    await w.project();
    expect(w.sheetsFor('p1')).toHaveLength(1);
    (w.tokens.hero as { resources: unknown }).resources = { hp: { current: 3, max: 12 } };
    await w.project();
    expect(w.sheetsFor('p1').at(-1)?.[0]?.resources[0]?.current).toBe(3);
    w.control.set('hero', 'p1', false);
    expect(w.sheetsFor('p1').at(-1)).toEqual([]);
  });

  it('keeps the sheet of a hero nobody sees (down in the dark, in the fog, the map hidden), not of one whose token the GM hid', () => {
    const w = world();
    delete w.shown.hero;
    w.control.set('hero', 'p1', true);
    expect(w.sheetsFor('p1').at(-1)?.map(({ tokenId }) => tokenId)).toEqual(['hero']);
    w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'text', section: 0, item: 0, index: 1, text: '1d8 + 3' } });
    expect(w.rollFor).toHaveBeenCalledOnce();
    w.control.set('hero', 'p1', false);
    (w.tokens.hero as { isHidden?: boolean }).isHidden = true;
    w.control.set('hero', 'p1', true);
    expect(w.sheetsFor('p1').at(-1)).toEqual([]);
    w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'text', section: 0, item: 0, index: 1, text: '1d8 + 3' } });
    expect(w.rollFor).toHaveBeenCalledOnce();
  });

  it('rolls what the sheet offers, as the player, and nothing for a token they do not control or a roll not there', () => {
    const w = world();
    w.control.set('hero', 'p1', true);
    w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'text', section: 0, item: 0, index: 1, text: '1d8 + 3' } });
    expect(w.rollFor).toHaveBeenCalledWith(ANA, '1d8+3', { abilityName: 'Sword' });
    // A bare bonus, which Atlas adds to the dice set's default roll, with the side asked for.
    w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'check', index: 1, side: 'advantage' } });
    expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '+2', { abilityName: 'DEX check', advantage: 'advantage' });
    w.rollFor.mockClear();
    // Other text at that place (an older page cuts the text another way) rolls nothing.
    w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'text', section: 0, item: 0, index: 1 } });
    expect(w.rollFor).not.toHaveBeenCalled();
    w.rollFor.mockClear();
    w.handler().onMessage?.(BEN, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'check', index: 0 } });
    w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'ogre', roll: { kind: 'check', index: 0 } });
    w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'save', index: 0 } });
    expect(w.rollFor).not.toHaveBeenCalled();
  });

  it("rolls a side written into the text (Atlas 0.18 `adv`, `dis`) as the roll's side, not in the formula, and lets a side the player asks for cancel it", () => {
    // A fresh world per roll: a player's rolls are rate limited.
    const rolled = (index: number, text: string, side?: 'advantage' | 'disadvantage') => {
      const w = world(undefined, 'Stealth +5 adv. Hit: 1d8 + 3 dis.');
      w.control.set('hero', 'p1', true);
      w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'text', section: 0, item: 0, index, text, ...(side ? { side } : {}) } });
      return w;
    };
    expect(rolled(0, '+5 adv').rollFor).toHaveBeenCalledWith(ANA, '+5', { abilityName: 'Sword', advantage: 'advantage' });
    expect(rolled(1, '1d8 + 3 dis').rollFor).toHaveBeenCalledWith(ANA, '1d8+3', { abilityName: 'Sword', advantage: 'disadvantage' });
    // The same side asked for changes nothing; the opposite one cancels the written one.
    expect(rolled(0, '+5 adv', 'advantage').rollFor).toHaveBeenCalledWith(ANA, '+5', { abilityName: 'Sword', advantage: 'advantage' });
    expect(rolled(0, '+5 adv', 'disadvantage').rollFor).toHaveBeenCalledWith(ANA, '+5', { abilityName: 'Sword' });
    // The GM finds the formula again without the word, for the rerolls a thrown roll may hold.
    const w = world(undefined, 'Stealth +5 adv. Hit: 1d8 + 3 dis.');
    w.control.set('hero', 'p1', true);
    expect(w.host.rollFormula(ANA, 'hero', { kind: 'text', section: 0, item: 0, index: 1, text: '1d8 + 3 dis' })).toBe('1d8+3');
  });

  it("names a roll of the player's sheet from the GM's own copy, and nothing for a token they do not control or a roll not there", () => {
    const w = world();
    w.control.set('hero', 'p1', true);
    expect(w.host.rollLabel(ANA, 'hero', { kind: 'text', section: 0, item: 0, index: 1, text: '1d8 + 3' })).toBe('Sword');
    expect(w.host.rollLabel(ANA, 'hero', { kind: 'check', index: 1 })).toBe('DEX check');
    expect(w.host.rollLabel(BEN, 'hero', { kind: 'check', index: 1 })).toBeNull();
    expect(w.host.rollLabel(ANA, 'ogre', { kind: 'check', index: 1 })).toBeNull();
    expect(w.host.rollLabel(ANA, 'hero', { kind: 'save', index: 0 })).toBeNull();
    expect(w.rollFor).not.toHaveBeenCalled();
  });

  it("sends Atlas's card beside the text sheet, and rolls only what the card it drew holds", () => {
    const card: SheetCard = {
      html: '<div class="atlas-statblock"><span data-connect-roll="0">Claws</span></div>', css: '', variables: {},
      rolls: [{ formula: '1d6+2', text: 'Claws', label: 'Attack' }],
    };
    const w = world((token) => (token.name === 'Anna' ? card : undefined));
    w.control.set('hero', 'p1', true);
    expect(w.sheetsFor('p1')[0]?.[0]).toMatchObject({ card, sheet: { name: 'Anna' } });
    w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'card', index: 0, text: 'Claws', side: 'advantage' } });
    expect(w.rollFor).toHaveBeenCalledWith(ANA, '1d6+2', { abilityName: 'Attack', advantage: 'advantage' });
    w.rollFor.mockClear();
    // Other text at that place, or a place the card has no roll at, rolls nothing.
    w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'card', index: 0, text: '99d100' } });
    w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'card', index: 1, text: 'Claws' } });
    expect(w.rollFor).not.toHaveBeenCalled();
  });

  describe('played on', () => {
    /** Ana plays Anna by her card; what she was sent since the last look. */
    const played = async () => {
      const w = world((token) => (token.name === 'Anna' ? HERO : undefined), undefined, true);
      w.control.set('hero', 'p1', true);
      await w.project();
      let seen = w.sent.length;
      const news = () => { const since = w.sent.slice(seen).map(([to, message]) => ({ to, ...message })); seen = w.sent.length; return since; };
      const play = (play: object, seq: number, player = ANA) => w.handler().onMessage?.(player, { v: 1, type: 'sheet-play', tokenId: 'hero', play, seq } as never);
      return { ...w, news, play };
    };

    it('starts with the values as they are, and answers each tick with the new ones, under its number', async () => {
      const w = await played();
      expect(w.sheetsFor('p1')[0]?.[0]).toMatchObject({ card: { play: PLAY }, state: { marks: {} } });
      w.play({ kind: 'mark', values: { hope: 4 } }, 1);
      expect(w.tokens.hero).toMatchObject({ resources: { hope: { current: 4, max: 6 } } });
      expect(w.news()).toEqual([{ to: 'p1', v: 1, type: 'sheet-state', tokenId: 'hero', resources: [{ name: 'HP', current: 7, max: 12, color: '#22c55e' }], state: { marks: { hope: 4 } }, seq: 1 }]);
    });

    it('answers what cannot be done with why', async () => {
      const w = await played();
      w.play({ kind: 'mark', values: { hope: 3 } }, 1);
      w.news();
      w.play({ kind: 'use', use: 'dive' }, 2);
      expect(w.news()).toEqual([{ to: 'p1', v: 1, type: 'sheet-refused', tokenId: 'hero', refusal: { reason: 'short', of: 'hope' }, seq: 2 }]);
      expect(w.tokens.hero).toMatchObject({ resources: { hope: { current: 3 } } });
      // A token of someone else's, and more taps a second than a hand has.
      w.play({ kind: 'mark', values: { hope: 0 } }, 1, BEN);
      expect(w.news()).toEqual([expect.objectContaining({ to: 'p2', type: 'sheet-refused', refusal: { reason: 'no' } })]);
      for (let seq = 3; seq < 40; seq += 1) w.play({ kind: 'mark', values: { hope: seq % 6 } }, seq);
      expect(w.news().filter((message) => message.type === 'sheet-refused').at(-1)).toMatchObject({ refusal: { reason: 'busy' } });
      // Told a few times, not once for each: a page that floods the GM's window gets nothing worked out.
      for (let seq = 40; seq < 400; seq += 1) w.play({ kind: 'mark', values: { hope: seq % 6 } }, seq);
      expect(w.news().length).toBeLessThan(6);
    });

    it("tells the player of the GM's own changes, as values alone once their page takes them", async () => {
      const w = await played();
      w.set('hero', { hope: { current: 5, max: 6 } });
      // A page that has not asked for anything yet may be an older one: it gets the sheet anew.
      expect(w.news()).toEqual([expect.objectContaining({ to: 'p1', type: 'token-sheets' })]);
      w.play({ kind: 'mark', values: { hope: 4 } }, 1);
      w.news();
      w.set('hero', { hope: { current: 1, max: 6 } });
      expect(w.news()).toEqual([expect.objectContaining({ to: 'p1', type: 'sheet-state', state: { marks: { hope: 1 } } })]);
      w.set('ogre', { hp: { current: 9, max: 59 } });
      expect(w.news()).toEqual([]);
    });

    it('adds an Experience to a roll of the card that takes one, and pays for it', async () => {
      const w = await played();
      w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'card', index: 0, text: '+1', with: { bonuses: ['Old sailor'] } } });
      expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '+1+2[Old sailor]', { abilityName: 'Agility', from: { tokenId: 'hero', experience: true } });
      expect(w.tokens.hero).toMatchObject({ resources: { hope: { current: 5 } } });
      expect(w.news()).toEqual([expect.objectContaining({ type: 'sheet-state', state: { marks: { hope: 5 } } })]);
      // Damage takes none: rolled as it is, and nothing is paid.
      w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'card', index: 1, text: 'd6', with: { bonuses: ['Old sailor'] } } });
      expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '1d6', { abilityName: 'Oar', from: { tokenId: 'hero' } });
      expect(w.news()).toEqual([]);
    });

    it('calls a trait written by its first letters by its whole name, on a sheet with Hope and Fear only', () => {
      const plain: CardPlay = { tracks: PLAY.tracks, bonuses: PLAY.bonuses, uses: PLAY.uses };
      for (const [play, name] of [[PLAY, 'Knowledge'], [plain, 'KNO']] as const) {
        const w = world((token) => (token.name === 'Anna' ? { ...HERO, play } : undefined), undefined, true);
        w.control.set('hero', 'p1', true);
        w.handler().onMessage?.(ANA, { v: 1, type: 'sheet-roll', tokenId: 'hero', roll: { kind: 'card', index: 2, text: '+2' } });
        expect(w.rollFor).toHaveBeenLastCalledWith(ANA, '+2', { abilityName: name, from: { tokenId: 'hero' } });
      }
    });

    it('offers nothing to mark or use where nothing can be kept', () => {
      const w = world(() => HERO);
      w.control.set('hero', 'p1', true);
      const [entry] = w.sheetsFor('p1')[0]!;
      expect([entry?.card?.play, entry?.state, entry?.card?.html]).toEqual([undefined, undefined, HERO.html]);
    });
  });

  it('leaves out a card too large to send, and keeps the text sheet', () => {
    const big: SheetCard = { html: 'x'.repeat(150_000), css: 'y'.repeat(60_000), variables: {}, rolls: [] };
    const w = world(() => big);
    w.control.set('hero', 'p1', true);
    w.control.set('ogre', 'p1', true);
    const entries = w.sheetsFor('p1').at(-1);
    expect(entries?.some((entry) => entry.card)).toBe(false);
    expect(entries?.map((entry) => entry.sheet?.name)).toEqual(['Anna', 'Ogre']);
  });
});

describe('a change of a hero\u2019s gear', () => {
  const geared: SheetCard = {
    ...HERO, play: {
      ...PLAY, gear: [
        { id: 'in-hook', name: 'Boat Hook', kind: 'weapon' },
        { id: 'in-tonic', name: 'Brine Tonic', kind: 'item', ways: [[{ id: 'tonic', name: 'Brine Tonic', cost: [], gain: [{ of: 'hope', amount: 0, dice: '1d4' }] }]] },
      ],
    },
  };
  const DONE = { thing: { item: { id: 'in-tonic', name: 'Brine Tonic', kind: 'item' as const }, field: 'inventory', row: 0, cells: ['Brine Tonic'] }, left: 0 };
  const gearWorld = async (change: (token: { name?: unknown }, change: GearChange) => Promise<GearDone | null>) => {
    const w = world(() => geared, undefined, true, change);
    w.control.set('hero', 'p1', true);
    await w.project();
    const ask = (play: object, seq = 1, tokenId = 'hero'): void => { w.handler().onMessage?.(ANA, { type: 'sheet-play', tokenId, seq, play } as never); };
    const refusals = () => w.sent.filter(([, message]) => message.type === 'sheet-refused').map(([, message]) => (message as Extract<ControlMessage, { type: 'sheet-refused' }>).refusal);
    return { ...w, ask, refusals };
  };
  const settled = async (): Promise<void> => { for (let n = 0; n < 10; n += 1) await Promise.resolve(); };

  it('goes to the note with no words of the player\u2019s, one at a time', async () => {
    let finish: (done: GearDone | null) => void = () => undefined;
    const change = vi.fn((_token: { name?: unknown }, _change: GearChange) => new Promise<GearDone | null>((resolve) => { finish = resolve; }));
    const w = await gearWorld(change);
    w.ask({ kind: 'gear', do: 'wear', item: 'in-hook', away: ['on-spear'] });
    w.ask({ kind: 'gear', do: 'wear', item: 'in-hook' }, 2);
    await settled();
    expect(change.mock.calls.map(([token, asked]) => [token.name, asked])).toEqual([['Anna', { do: 'wear', item: 'in-hook', away: ['on-spear'] }]]);
    expect(w.refusals()).toEqual([{ reason: 'busy' }]);
    finish(DONE);
    await settled();
    w.ask({ kind: 'gear', do: 'wear', item: 'in-hook' }, 3);
    await settled();
    expect(change).toHaveBeenCalledTimes(2);
  });

  it('puts a thing back whose die could not be rolled', async () => {
    const change = vi.fn((_token: { name?: unknown }, _change: GearChange) => Promise.resolve<GearDone | null>(DONE));
    const w = await gearWorld(change);
    w.rollFor.mockReturnValue(null);
    w.ask({ kind: 'gear', do: 'spend', item: 'in-tonic' });
    await settled();
    expect(change.mock.calls.map(([, asked]) => asked)).toEqual([{ do: 'spend', item: 'in-tonic' }, { do: 'give', cells: ['Brine Tonic'] }]);
    expect(w.refusals()).toEqual([{ reason: 'busy' }]);
  });

  it('is refused for another\u2019s token, for a thing that is not there, and where the note did not change', async () => {
    const change = vi.fn((_token: { name?: unknown }, _change: GearChange) => Promise.resolve<GearDone | null>(null));
    const w = await gearWorld(change);
    w.ask({ kind: 'gear', do: 'wear', item: 'in-hook' }, 1, 'ogre');
    w.ask({ kind: 'gear', do: 'wear', item: 'crown' }, 2);
    await settled();
    expect(change).not.toHaveBeenCalled();
    w.ask({ kind: 'gear', do: 'wear', item: 'in-hook' }, 3);
    await settled();
    expect(w.refusals().at(-1)).toEqual({ reason: 'no' });
    change.mockRejectedValueOnce(new Error('disk'));
    vi.spyOn(console, 'warn').mockImplementationOnce(() => undefined);
    w.ask({ kind: 'gear', do: 'wear', item: 'in-hook' }, 4);
    await settled();
    w.ask({ kind: 'gear', do: 'wear', item: 'in-hook' }, 5);
    await settled();
    expect(change).toHaveBeenCalledTimes(3);
  });
});
