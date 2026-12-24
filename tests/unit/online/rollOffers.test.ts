import { describe, expect, it } from 'vitest';
import type { CardPlay, CardState, RollFrom } from '../../../packages/atlas-host/src/sheets/cardPlay';
import { damageText, nothingText, rollOffers, withLanded, withPast, type LandedRoll } from '../../../src/app/online/page/rollOffers';

const STRESS = { of: 'stress', amount: 1 } as const;
const HOPE = { of: 'hope', amount: 1 } as const;
const PLAY: CardPlay = {
  duality: true, bonuses: [], proficiency: { base: 1 },
  tracks: [{ key: 'hope', label: 'Hope', max: 6, counts: 'down', of: 'hope' }, { key: 'stress', label: 'Stress', max: 6, counts: 'up', of: 'stress' }],
  keeps: [{ id: 'shell', name: 'Lucky Shell', as: 'number', label: 'Your number', least: 1, most: 12 }, { id: 'wave', name: 'Wave', as: 'die', label: 'Wave Die', least: 4, most: 20, start: 4 }],
  uses: [
    { id: 'shell', name: 'Lucky Shell', cost: [], gain: [HOPE], keep: 'shell', when: { after: 'duality', die: 'either', shows: 'kept' } }, { id: 'shell~2', name: 'Lucky Shell', cost: [], gain: [STRESS], keep: 'shell', when: { after: 'duality', die: 'either', shows: 'kept' } },
    { id: 'oar', name: 'Oar', cost: [], gain: [], weapon: 'Oar', melee: true, roll: { name: 'Attack', bonus: 1, attack: true, trait: 'strength' } },
    { id: 'oar~2', name: 'Oar', cost: [], gain: [], weapon: 'Oar', melee: true, damage: { dice: '1d8', rules: { tells: { shows: 'most', text: 'The target is wet.' } } } },
    { id: 'net', name: 'Net', cost: [], gain: [], weapon: 'Net', roll: { name: 'Attack', bonus: 1, attack: true, trait: 'finesse' } },
    { id: 'tangled', name: 'Tangled', cost: [], gain: [], weapon: 'Net', when: { after: 'attack' }, damage: { dice: '1d6', other: true }, results: [{ least: 1, most: 1, text: 'You must mark a Stress to fold it.', options: [{ cost: [STRESS], gain: [] }] }] },
    { id: 'wave', name: 'Wave', cost: [STRESS], gain: [], chain: true, keep: 'wave', damage: { dice: '1d4' }, when: { after: 'damage', melee: true } },
    { id: 'spin', name: 'Spin', cost: [{ of: 'hope', amount: 2 }], gain: [], again: { of: 'either' }, when: { after: 'duality', trait: 'strength' } },
    { id: 'pick', name: 'Pick', cost: [], gain: [], again: { of: 'damage' }, when: { after: 'damage' } },
    { id: 'dread', name: 'Dread', cost: [STRESS], gain: [], next: { fear: true }, when: { after: 'attack', only: 'success' } },
    { id: 'song', name: 'Song', cost: [HOPE], gain: [], when: { after: 'attack' } },
  ],
};
const state = (hope: number, stress: number, kept: Record<string, number> = {}): CardState => ({ marks: { hope, stress }, kept });
let nextId = 0;
const die = (sides: number, value: number, more: object = {}) => ({ die: `d${sides}`, value, ...more });
const check = (hope: number, fear: number, from: Partial<RollFrom> = {}, ability = ''): LandedRoll => {
  nextId += 1;
  return { id: `r${nextId}`, dice: [die(12, hope, { colorName: 'Hope' }), die(12, fear, { colorName: 'Fear' })], total: hope + fear, ...(ability ? { ability } : {}), from: { tokenId: 'a', ...from } };
};
const damage = (use: string, ...dice: ReturnType<typeof die>[]): LandedRoll => {
  nextId += 1;
  return { id: `r${nextId}`, dice, total: dice.reduce((sum, { value }) => sum + value, 0), from: { tokenId: 'a', use } };
};
const rows = (play: CardPlay, now: CardState, ...rolls: LandedRoll[]): string[] => rollOffers(play, now, rolls).map(({ label, text, buttons, picks }) => [label, text, ...(picks ? [picks.map(({ value }) => value).join('/')] : []), ...buttons.map((button) => `[${button.text}]`)].filter(Boolean).join(' '));
const read = (now: CardState, ...rolls: LandedRoll[]): string[] => rows(PLAY, now, ...rolls);

describe('what a roll brings', () => {
  it('is a Hope with Hope, a Stress cleared too on a critical, as far as the hero has room, and nothing with Fear or for a reaction', () => {
    expect(read(state(2, 3), check(9, 4))).toEqual(['With Hope [Gain a Hope]']);
    expect(read(state(2, 3), check(5, 5))).toEqual(['Critical success [Gain a Hope and clear a Stress]']);
    expect(read(state(6, 3), check(5, 5))).toEqual(['Critical success [Clear a Stress]']);
    expect([read(state(6, 0), check(5, 5)), read(state(2, 3), check(4, 9)), read(state(2, 3), check(5, 5, { reaction: true }))]).toEqual([[], [], []]);
  });

  it('is lost where the hero had no room for it while the roll lay there, whatever they spend later', () => {
    const roll = withPast(PLAY, state(6, 3), check(5, 5));
    expect(read(state(5, 3), roll)).toEqual(['Critical success [Clear a Stress]']);
    expect(read(state(5, 1), withPast(PLAY, state(5, 0), roll))).toEqual([]);
    const lucky = withPast(PLAY, state(6, 3, { shell: 7 }), check(4, 7));
    expect(read(state(2, 3, { shell: 7 }), lucky)).toEqual(['Lucky Shell: a 7 on the Fear Die [Clear a Stress]']);
    const kept = check(9, 4);
    expect(withPast(PLAY, state(5, 3), kept)).toBe(kept);
  });

  it("is the benefit of the hero's number on either die, once where both show it", () => {
    const now = state(2, 3, { shell: 7 });
    expect(read(now, check(4, 7))).toEqual(['Lucky Shell: a 7 on the Fear Die [Gain a Hope] [Clear a Stress]']);
    expect(read(now, check(7, 7))[1]).toBe('Lucky Shell: a 7 on both dice [Gain a Hope] [Clear a Stress]');
    expect(read(state(2, 3, { shell: 11 }), check(11, 12))).toEqual(['Lucky Shell: an 11 on the Hope Die [Gain a Hope] [Clear a Stress]']);
    // Not before one is picked, and only what would change something.
    expect(read(state(2, 3), check(4, 7))).toEqual([]);
    expect(read(state(6, 3, { shell: 7 }), check(4, 7))).toEqual(['Lucky Shell: a 7 on the Fear Die [Clear a Stress]']);
    expect(read(state(6, 0, { shell: 7 }), check(4, 7))).toEqual(['Lucky Shell: a 7 on the Fear Die Nothing to gain right now.']);
    // A number is a number on a reaction roll too; a die that lies there struck out is none.
    expect(read(now, check(7, 3, { reaction: true }))).toEqual(['Lucky Shell: a 7 on the Hope Die [Gain a Hope] [Clear a Stress]']);
    const again = check(9, 3);
    again.dice.unshift(die(12, 7, { colorName: 'Hope', rerolled: true }));
    expect(read(now, again)).toEqual(['With Hope [Gain a Hope]']);
  });

  it("is the die a weapon asks for after its attack, then what its number means", () => {
    expect(read(state(6, 0), check(4, 9, { use: 'net' }))).toEqual(['Tangled [Roll 1d6]', 'Dread: if it hits [Mark a Stress · Fear Die to the next damage]']);
    // Another weapon's die is none of this attack's.
    expect(read(state(6, 0), check(4, 9, { use: 'oar' })).some((row) => row.startsWith('Tangled'))).toBe(false);
    const one = damage('tangled', die(6, 1));
    expect(read(state(6, 0), one)).toEqual(['Tangled: a 1 You must mark a Stress to fold it. [Mark a Stress]']);
    const four = damage('tangled', die(6, 4));
    expect([read(state(6, 0), four), nothingText(PLAY, state(6, 0), four), nothingText(PLAY, state(6, 0), one)]).toEqual([[], 'Tangled: 4, nothing happens.', '']);
  });

  it('is what may be rolled again, by the trait of the roll, and what is not worth it is left out', () => {
    expect(read(state(6, 0), check(4, 9, { use: 'oar' })).at(-1)).toBe('Roll again? [Spin, Hope Die · Spend 2 Hope] [Spin, Fear Die · Spend 2 Hope]');
    expect(read(state(6, 0), check(4, 9, {}, 'STR'))).toEqual(['Roll again? [Spin, Hope Die · Spend 2 Hope] [Spin, Fear Die · Spend 2 Hope]']);
    expect(read(state(1, 0), check(4, 9, { use: 'oar' })).at(-1)).not.toContain('Roll again?');
    expect(read(state(6, 0), check(5, 5, { use: 'oar' })).join()).not.toContain('Roll again?');
    expect(rollOffers(PLAY, state(6, 0), [check(4, 9, { use: 'oar' })]).at(-1)?.buttons.map(({ does }) => does)).toEqual([{ kind: 'use', use: 'spin', dice: [0] }, { kind: 'use', use: 'spin', dice: [1] }]);
  });

  it('is what a hit in Melee brings after its damage, which ends what was for the attack', () => {
    const attack = check(4, 9, { use: 'oar' });
    const hit = damage('oar~2', die(8, 8));
    expect(read(state(6, 0), attack, hit)).toEqual(['Oar The target is wet.', 'Wave [Mark a Stress · roll d4s until one is lower]', 'Roll dice again? 8 [Pick]']);
    expect(read(state(6, 0), damage('oar~2', die(8, 3))).join()).not.toContain('wet');
  });

  it('leaves out what an ability costs without looking at the dice, and reminds of one that waits for Fear', () => {
    expect(read(state(6, 0), check(9, 4, { use: 'net' })).join()).not.toContain('Song');
    const brace: CardPlay = { ...PLAY, uses: [{ id: 'brace', name: 'Brace', cost: [], gain: [STRESS], when: { after: 'duality', came: 'fear', only: 'failure' } }] };
    expect([rows(brace, state(6, 2), check(4, 9)), rows(brace, state(6, 2), check(9, 4)), rows(brace, state(6, 0), check(4, 9)), rows(brace, state(6, 2), check(4, 9, { reaction: true }))])
      .toEqual([['Brace: with Fear, if it fails [Clear a Stress]'], [], [], []]);
  });

  it('is nothing on a sheet of a game without Hope and Fear', () => {
    const { duality: _none, ...other } = PLAY;
    expect(rollOffers(other, state(2, 3), [check(9, 4)])).toEqual([]);
  });
});

describe('the rolls that lie on the table', () => {
  const attack = check(4, 9, { use: 'oar' });
  const hit = damage('oar~2', die(8, 5));
  const wave = damage('wave', die(4, 2), die(4, 1));

  it('begin anew with a check, and hold one damage roll with what was added to it', () => {
    const rolls = [attack, hit, wave].reduce((lying, roll) => withLanded(PLAY, lying, roll), [] as LandedRoll[]);
    expect(rolls.map(({ id }) => id)).toEqual([attack.id, hit.id, wave.id]);
    expect(damageText(PLAY, rolls)).toBe('Damage in all: 5 + 3 = 8');
    const second = damage('oar~2', die(8, 6));
    expect(withLanded(PLAY, rolls, second).map(({ id }) => id)).toEqual([attack.id, second.id]);
    expect(withLanded(PLAY, rolls, check(2, 3))).toHaveLength(1);
    // A roll of the tray that is nothing of the sheet's changes nothing.
    expect(withLanded(PLAY, rolls, { id: 'tray', dice: [die(6, 2)], total: 2 })).toEqual(rolls);
  });

  it('keep one rolled again in its place', () => {
    const again = check(8, 9, { use: 'oar', again: attack.id });
    expect(withLanded(PLAY, [attack, hit], again).map(({ id }) => id)).toEqual([again.id, hit.id]);
    expect([damageText(PLAY, [attack, hit]), damageText(PLAY, [attack, damage('tangled', die(6, 3))])]).toEqual(['', '']);
  });
});
