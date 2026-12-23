import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { DiceRollResult, MapRules } from '@atlas-vtt/api-types';
import { offeredRulesOf } from '../../../src/app/online/atlas/toolParts';
import { stockDiceApi, type DiceView } from '../../../src/connect/stockDice/stockDice';
import {
  DAGGERHEART_PRESET, DICE_SET_FOLDER, dualitySet, HOPE_AND_FEAR, PlayersDice, rollsWithSet, rulesOfSet, vaultDualitySet,
} from '../../../src/connect/stockDice/playersDice';
import { stockGame, type RulesView } from '../../../src/connect/stockRules';

const D20 = { id: 'builtin:d20', name: 'd20', builtIn: true, dice: [{ count: 1, sides: 20 }], crit: 'natural' };
/** A set as Atlas saves one made in its dice settings: two coloured d12 without names. */
const STORED = {
  format: 1, id: 'set-1', name: 'Hope and Fear', crit: 'doubles',
  dice: [{ count: 1, sides: 12, colour: '#ca8a04' }, { count: 1, sides: 12, colour: '#1f1e21' }],
  advantage: { kind: 'die', sides: 6 }, disadvantage: { kind: 'die', sides: 6 },
};
const settle = async (): Promise<void> => { for (let turn = 0; turn < 20; turn++) await Promise.resolve(); };

/** A vault with these dice set files; `change` rewrites one and tells the listeners. */
function vaultWith(files: Record<string, string>) {
  const listeners = new Set<(file: { path: string }) => void>();
  const vault = {
    on: (_event: string, listener: (file: { path: string }) => void) => { listeners.add(listener); return listener; },
    offref: (listener: (file: { path: string }) => void) => { listeners.delete(listener); },
    adapter: {
      exists: (folder: string) => Promise.resolve(Object.keys(files).some((path) => path.startsWith(`${folder}/`))),
      list: () => Promise.resolve({ files: Object.keys(files), folders: [] }),
      read: (path: string) => Promise.resolve(files[path] ?? ''),
    },
  };
  return {
    app: { vault } as unknown as App,
    listeners,
    change: (path: string, text: string) => { files[path] = text; for (const listener of [...listeners]) listener({ path }); },
  };
}

describe('the dice players roll', () => {
  it('are two d12 told apart as Hope and Fear, with the colours and the advantage the stored set has', () => {
    const set = dualitySet(STORED);
    expect(set?.dice).toEqual([{ count: 1, sides: 12, name: 'Hope', colour: '#ca8a04' }, { count: 1, sides: 12, name: 'Fear', colour: '#1f1e21' }]);
    expect(set).toMatchObject({ name: 'Hope and Fear', crit: 'doubles', advantage: { kind: 'die', sides: 6 }, disadvantage: { kind: 'die', sides: 6 } });
    // The stored set is left as it is, and the roll's goes by another id: Atlas takes a collection's own set by its id.
    expect(STORED.dice[0]).toEqual({ count: 1, sides: 12, colour: '#ca8a04' });
    expect(set?.id).toBe('connect:set-1');
    expect(set && rulesOfSet(set)).toEqual({ defaultRoll: '2d12', crit: 'doubles' });
  });

  it('keep the names a set gives them, and let the one named die say which is which', () => {
    const named = { ...STORED, dice: [{ count: 1, sides: 12, name: 'Fear', colour: '#111111' }, { count: 1, sides: 12, name: 'Hope', colour: '#eeeeee' }] };
    expect(dualitySet(named)).toMatchObject({ id: 'set-1', dice: named.dice });
    const halfNamed = dualitySet({ ...STORED, dice: [{ count: 1, sides: 12, name: 'Fear', colour: '#111111' }, { count: 1, sides: 12, colour: '#eeeeee' }] });
    expect(halfNamed?.dice.map((die) => die.name)).toEqual(['Fear', 'Hope']);
  });

  it('take two different colours where the set rolls both dice alike', () => {
    const alike = dualitySet({ ...STORED, dice: [{ count: 2, sides: 12, colour: '#ff0000' }] });
    expect(alike?.dice).toEqual(HOPE_AND_FEAR.dice);
  });

  it('are read from no other set', () => {
    for (const other of [
      null, 'x', D20, { ...STORED, crit: 'natural' }, { ...STORED, id: '' }, { ...STORED, dice: [{ count: 1, sides: 12 }] }, { ...STORED, dice: [{ count: 2, sides: 10 }] },
      { ...STORED, dice: [{ count: 2, sides: 12 }, { count: 1, sides: 12 }] }, { ...STORED, dice: [{ count: 1, sides: 12 }, { count: 1, sides: 20 }] }, { defaultRoll: '2d12', crit: 'doubles' },
    ]) expect(dualitySet(other)).toBeNull();
  });

  it("come from the vault's set that names them, else its first", () => {
    const file = (path: string, set: unknown): { path: string; text: string } => ({ path: `${DICE_SET_FOLDER}/${path}`, text: JSON.stringify(set) });
    const named = { ...STORED, id: 'named', dice: [{ count: 1, sides: 12, name: 'Hope', colour: '#eeeeee' }, { count: 1, sides: 12, name: 'Fear', colour: '#111111' }] };
    expect(vaultDualitySet([file('b.json', { ...STORED, id: 'second' }), file('a.json', STORED), file('0.json', D20)])?.id).toBe('connect:set-1');
    expect(vaultDualitySet([file('a.json', STORED), file('z.json', named)])?.id).toBe('named');
    expect(vaultDualitySet([{ path: `${DICE_SET_FOLDER}/bad.json`, text: '{' }, file('0.json', D20)])).toBeNull();
  });
});

describe('which dice a table gives its players', () => {
  it("Daggerheart players roll the vault's Hope and Fear while the collection keeps the GM's d20", async () => {
    const vault = vaultWith({ [`${DICE_SET_FOLDER}/Hope and Fear.json`]: JSON.stringify(STORED) });
    const dice = new PlayersDice(vault.app);
    // Until the vault's sets are read, Connect's own.
    expect(dice.setFor({ systemPresetId: DAGGERHEART_PRESET, diceSet: D20 })).toBe(HOPE_AND_FEAR);
    await settle();
    expect(dice.setFor({ systemPresetId: DAGGERHEART_PRESET, diceSet: D20 })?.id).toBe('connect:set-1');
    // Another colour in the set reaches the next roll; a file elsewhere is not read.
    vault.change(`${DICE_SET_FOLDER}/Hope and Fear.json`, JSON.stringify({ ...STORED, dice: [{ count: 1, sides: 12, colour: '#00ff00' }, { count: 1, sides: 12, colour: '#0000ff' }] }));
    await settle();
    expect(dice.setFor({ systemPresetId: DAGGERHEART_PRESET, diceSet: D20 })?.dice[0]?.colour).toBe('#00ff00');
    dice.dispose();
    expect(vault.listeners.size).toBe(0);
  });

  it("every other game's players roll the collection's own set, as does a table that named its duality dice", async () => {
    const dice = new PlayersDice(vaultWith({}).app);
    await settle();
    expect(dice.setFor({ systemPresetId: 'builtin:dnd5e', diceSet: D20 })).toBeNull();
    expect(dice.setFor({ systemPresetId: undefined, diceSet: undefined })).toBeNull();
    const named = { ...STORED, dice: [{ count: 1, sides: 12, name: 'Hope', colour: '#eeeeee' }, { count: 1, sides: 12, name: 'Fear', colour: '#111111' }] };
    expect(dice.setFor({ systemPresetId: DAGGERHEART_PRESET, diceSet: named })).toBeNull();
    // A duality set for the whole table, its dice without names: the same dice, named.
    expect(dice.setFor({ systemPresetId: undefined, diceSet: STORED })?.id).toBe('connect:set-1');
    expect(dice.setFor({ systemPresetId: DAGGERHEART_PRESET, diceSet: undefined })).toBe(HOPE_AND_FEAR);
  });

  it("reads the game from the map's collection and the dice from the view that shows it", () => {
    const view: RulesView = {
      mapPath: () => 'maps/one.atlasmap',
      serviceManager: {
        getToolController: () => ({ getDiceTool: () => ({ getDiceRules: () => D20 }) }),
        getAssetService: () => ({ getCollectionForMap: () => 'Main', getCollectionSettings: () => ({ systemPresetId: DAGGERHEART_PRESET }) }),
      },
    };
    expect(stockGame([view], 'maps/one.atlasmap')).toEqual({ systemPresetId: DAGGERHEART_PRESET, diceSet: D20 });
    expect(stockGame([view], 'maps/two.atlasmap')).toEqual({ systemPresetId: DAGGERHEART_PRESET, diceSet: undefined });
    expect(stockGame([view], null)).toEqual({ systemPresetId: undefined, diceSet: undefined });
  });
});

describe("a player's roll with their own dice", () => {
  function table(playersSet: (mapPath: string | null) => typeof HOPE_AND_FEAR | null) {
    const rolled: Array<{ formula: string; options: { set?: unknown; advantage?: unknown } }> = [];
    const view: DiceView = {
      viewId: 'a', mapPath: () => 'maps/one.atlasmap',
      serviceManager: {
        getEventBus: () => ({ on: vi.fn(), off: vi.fn(), emit: vi.fn() }),
        getToolController: () => ({ getDiceTool: () => ({
          rollDice: (formula: string, _source: unknown, _origin: unknown, options: { set?: unknown }) => {
            rolled.push({ formula, options });
            return { id: `r${rolled.length}`, timestamp: 1, formula, rolls: [], modifiers: 0, total: 0 } as unknown as DiceRollResult;
          },
        }) }),
      },
    };
    return { api: stockDiceApi({ views: () => [view], onViewsChanged: () => () => undefined, add: () => () => undefined, playersSet }), rolled };
  }

  it("goes to Atlas's dice tool with their set; damage and a d20 are rolled as the collection rolls them", () => {
    const asked: Array<string | null> = [];
    const { api, rolled } = table((mapPath) => { asked.push(mapPath); return HOPE_AND_FEAR; });
    for (const formula of ['2d12', '2d12+3', '+2', '1d8+1', '1d20', '2d12kh1']) api.roll({ formula, mapPath: 'maps/two.atlasmap', rolledBy: 'Ana' });
    api.roll({ formula: '1d20', rolledBy: 'Ana', advantage: 'advantage' } as never);
    expect(rolled.map((roll) => roll.options.set === HOPE_AND_FEAR)).toEqual([true, true, true, false, false, false, true]);
    // The player's own map decides, else the one the roll is made on.
    expect(asked).toEqual(['maps/two.atlasmap', 'maps/two.atlasmap', 'maps/two.atlasmap', 'maps/one.atlasmap']);
  });

  it("is the collection's where players have no dice of their own", () => {
    const { api, rolled } = table(() => null);
    api.roll({ formula: '+2', rolledBy: 'Ana' });
    expect(rolled[0]?.options).toEqual({ setAppearance: true });
  });

  it('knows which rolls are theirs', () => {
    expect(['+1', ' - 2', '2d12', '2D12 + 1'].map((formula) => rollsWithSet(formula))).toEqual([true, true, true, true]);
    expect(['1d12', '12d12', '2d120', '2d12!', '1d6+2d12'].map((formula) => rollsWithSet(formula))).toEqual([false, false, false, false, false]);
    expect(rollsWithSet('1d6', 'disadvantage')).toBe(true);
  });
});

describe('the rules the players\' tray is told', () => {
  const forMap = (): MapRules => ({ dice: { defaultRoll: '1d20', crit: 'natural' } } as unknown as MapRules);
  it("are the players' dice where they have their own, else the collection's", () => {
    const own = { rules: { forMap, playersDice: () => rulesOfSet(HOPE_AND_FEAR) } };
    expect(offeredRulesOf(own as never)('maps/one.atlasmap')).toEqual({ defaultRoll: '2d12', crit: 'doubles' });
    expect(offeredRulesOf({ rules: { forMap, playersDice: () => null } } as never)('maps/one.atlasmap')).toEqual({ defaultRoll: '1d20', crit: 'natural' });
    expect(offeredRulesOf({ rules: { forMap } } as never)('maps/one.atlasmap')).toEqual({ defaultRoll: '1d20', crit: 'natural' });
  });
});
