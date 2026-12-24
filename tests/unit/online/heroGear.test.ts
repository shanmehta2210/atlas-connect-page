import { describe, expect, it } from 'vitest';
import { changeGear, gearOf, gearShape, readBook, steadyBonuses, NO_BOOK, type GearChange } from '../../../src/connect/heroGear';

const TEMPLATE = {
  fields: [
    { key: 'level', type: 'rating' }, { key: 'agi', type: 'text', label: 'AGI' }, { key: 'evasion', type: 'number' }, { key: 'major', type: 'number', label: 'Major' }, { key: 'severe', type: 'number', label: 'Severe' },
    { key: 'armor', type: 'number', label: 'Armor', tracks: { counts: 'down' } },
    { key: 'gear', type: 'scores', slots: ['Weapon', 'Trait & Range', 'Damage Dice & Type', 'Feature'] }, { key: 'gear_pack', type: 'scores', slots: ['Weapon', 'Trait & Range', 'Damage Dice & Type', 'Feature'] },
    { key: 'ac', type: 'scores', slots: ['Armor', 'Base Thresholds', 'Base Score', 'Feature'] }, { key: 'ac_pack', type: 'scores', slots: ['Armor', 'Base Thresholds', 'Base Score', 'Feature'] },
    { key: 'inventory', type: 'scores', slots: ['Item', 'Number', 'Used up, it does'] },
  ],
};
const SHAPE = gearShape(TEMPLATE)!;
const BOOK = readBook({
  weapons: { 'Boat Hook': ['Strength / Melee', 'd10 phy', '', 'both'], 'Hull Plank': ['Agility / Melee', 'd4 phy', 'Sturdy: +1 to Armor Score', 'secondary'], broken: 'no' },
  armors: { 'Cork Vest': ['5 / 11', '3', 'Light: +1 to Evasion'] },
  consumables: { 'Brine Tonic': 'Clear 1d4 Stress.', bad: 3 },
});
const hero = (): Record<string, unknown> => ({
  level: 2, agi: '+1', evasion: 10, major: 8, severe: 16, armor: 5,
  gear: [['Harpoon', 'Finesse / Far', 'd8 phy', ''], ['Hull Plank', 'Agility / Melee', 'd4 phy', 'Sturdy: +1 to Armor Score']], gear_pack: [['Boat Hook']],
  ac: [['Diving Suit', '6 / 14', '4', 'Leaden: \u22121 to Evasion and Agility']], ac_pack: [['Oilskin', '4 / 9', '2', '']],
  inventory: [['Brine Tonic', '3'], ['Rope'], ['Cork Vest'], ['Flare (2)', '', 'Lights up the deck']],
});
const after = (change: GearChange, note = hero()) => ({ done: changeGear(note, SHAPE, BOOK, change), note });
const ids = (note = hero()) => gearOf(note, SHAPE, BOOK).map(({ item }) => item.id);

describe('what a hero owns, from their note', () => {
  it('finds the tables and numbers by their headings', () => {
    expect(SHAPE).toMatchObject({ worn: { weapon: 'gear', armor: 'ac' }, pack: { weapon: 'gear_pack', armor: 'ac_pack', item: 'inventory' }, items: { count: 1, says: 2 }, level: 'level', armorCounts: 'down' });
    expect(SHAPE.numbers).toEqual({ agility: 'agi', evasion: 'evasion', major: 'major', severe: 'severe', armor: 'armor' });
    expect(gearShape({ fields: [{ key: 'gear', type: 'scores', slots: ['Weapon', 'Damage'] }] })).toBeNull();
    expect(gearShape('no')).toBeNull();
  });

  it('lists what is on first, then the pack, with what the book knows by name', () => {
    expect(ids()).toEqual(['on-harpoon', 'on-hull-plank', 'on-diving-suit', 'in-boat-hook', 'in-oilskin', 'in-brine-tonic', 'in-rope', 'in-cork-vest', 'in-flare']);
    const things = Object.fromEntries(gearOf(hero(), SHAPE, BOOK).map(({ item }) => [item.id, item]));
    expect(things['in-boat-hook']).toEqual({ id: 'in-boat-hook', name: 'Boat Hook', kind: 'weapon', hand: 'both', about: 'Strength / Melee \u00b7 d10 phy' });
    expect(things['in-cork-vest']).toMatchObject({ kind: 'armor', about: '5 / 11 \u00b7 Score 3' });
    expect(things['in-brine-tonic']).toEqual({ id: 'in-brine-tonic', name: 'Brine Tonic', kind: 'item', count: 3, says: 'Clear 1d4 Stress.' });
    expect(things['in-flare']).toMatchObject({ name: 'Flare', count: 2, says: 'Lights up the deck' });
  });

  it('lists only the tables the player may see, and tells two of a name apart', () => {
    expect(gearOf(hero(), SHAPE, BOOK, new Set(['inventory'])).every(({ field }) => field === 'inventory')).toBe(true);
    expect(ids({ inventory: [['Rope'], ['Rope']] })).toEqual(['in-rope', 'in-rope~2']);
    expect(gearOf({ inventory: 'broken', gear: { no: 1 } }, SHAPE, NO_BOOK)).toEqual([]);
  });
});

describe('bonuses a feature always gives', () => {
  it.each([
    ['Sturdy: +1 to Armor Score', { armor: 1 }], ['Leaden: \u22121 to Evasion and Agility', { evasion: -1, agility: -1 }], ['Clumsy: -1 to all character traits and Evasion', { evasion: -1, agility: -1, strength: -1, finesse: -1, instinct: -1, presence: -1, knowledge: -1 }],
    ['Lined: +2 to damage thresholds', { major: 2, severe: 2 }], ['Quick: When you make an attack, +1 to Evasion', {}], ['True: +1 to attack rolls', {}], ['Mark a Stress to gain +2 to Evasion against one attack.', {}], ['', {}],
  ])('%s', (text, bonuses) => { expect(steadyBonuses(text)).toEqual(bonuses); });
});

describe('changes of a hero\u2019s gear', () => {
  it('puts another armor on in place of the old one, and changes the numbers by the difference', () => {
    const { done, note } = after({ do: 'wear', item: 'in-oilskin', away: [] });
    expect(note).toMatchObject({ evasion: 11, agi: '+2', major: 6, severe: 11, armor: 3, ac: [['Oilskin', '4 / 9', '2', '']] });
    expect(note.ac_pack).toEqual([['Diving Suit', '6 / 14', '4', 'Leaden: \u22121 to Evasion and Agility']]);
    expect(done?.armor).toEqual({ key: 'armor', counts: 'down', before: 5, after: 3, off: 'diving suit', on: 'oilskin' });
  });

  it('is unarmored without one: Major the level, Severe twice the level, and back again', () => {
    const { note } = after({ do: 'stow', item: 'on-diving-suit' });
    expect(note).toMatchObject({ evasion: 11, major: 2, severe: 4, armor: 1, ac: [] });
    after({ do: 'wear', item: 'in-diving-suit', away: [] }, note);
    const { ac_pack, ...rest } = note;
    const { ac_pack: before, ...first } = hero();
    expect(rest).toEqual(first);
    expect(ac_pack).toEqual(before);
  });

  it('takes an armor out of the inventory by its name', () => {
    const { note } = after({ do: 'wear', item: 'in-cork-vest', away: [] });
    expect(note).toMatchObject({ evasion: 12, major: 7, severe: 13, armor: 4, ac: [['Cork Vest', '5 / 11', '3', 'Light: +1 to Evasion']] });
    expect(note.inventory).toEqual([['Brine Tonic', '3'], ['Rope', ''], ['Flare (2)', '', 'Lights up the deck']].map((row) => (row[0] === 'Rope' ? ['Rope'] : row)));
  });

  it('makes room for a weapon as the player says, in its place', () => {
    const { note } = after({ do: 'wear', item: 'in-boat-hook', away: ['on-harpoon', 'on-hull-plank'] });
    expect(note.gear).toEqual([['Boat Hook', 'Strength / Melee', 'd10 phy', '']]);
    expect(note.gear_pack).toEqual([['Harpoon', 'Finesse / Far', 'd8 phy', ''], ['Hull Plank', 'Agility / Melee', 'd4 phy', 'Sturdy: +1 to Armor Score']]);
    expect(note.armor).toBe(4);
    expect((after({ do: 'wear', item: 'in-boat-hook', away: [] }).note.gear as unknown[]).length).toBe(3);
  });

  it('uses up one of several, then the last, and gives back what was not used', () => {
    const { done, note } = after({ do: 'spend', item: 'in-brine-tonic' });
    expect(done?.left).toBe(2);
    expect((note.inventory as string[][])[0]).toEqual(['Brine Tonic', '2']);
    after({ do: 'give', cells: done!.thing.cells }, note);
    expect(note).toEqual(hero());
    const last = { inventory: [['Brine Tonic']] };
    const gone = after({ do: 'spend', item: 'in-brine-tonic' }, last).done!;
    expect(last.inventory).toEqual([]);
    after({ do: 'give', cells: gone.thing.cells }, last);
    expect(last.inventory).toEqual([['Brine Tonic']]);
  });

  it.each<GearChange>([
    { do: 'wear', item: 'on-harpoon', away: [] }, { do: 'stow', item: 'in-boat-hook' }, { do: 'spend', item: 'on-harpoon' }, { do: 'spend', item: 'nothing' }, { do: 'wear', item: 'in-rope', away: [] },
    { do: 'wear', item: 'in-boat-hook', away: ['on-diving-suit'] }, { do: 'wear', item: 'in-boat-hook', away: ['in-oilskin'] },
  ])('changes nothing for what cannot be done: %o', (change) => {
    const { done, note } = after(change);
    expect(done).toBeNull();
    expect(note).toEqual(hero());
  });
});
