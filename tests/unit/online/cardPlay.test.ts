import { describe, expect, it } from 'vitest';
import {
  bonusesText, choicesOfKeep, diceOf, fitsKeep, gained, isCardPlay, isCardState, isCheck, isPlayRefusal, isRollFrom, isRollWith, isSheetPlay, keptNumber, keptOf, limitText, mostOf, payable,
  proficiencyOf, refusalText, rolledDice, rulesText, settleBonuses, settleUse, trackFor, usedUp, useText, whenText, withBonuses, type CardKeep, type CardPlay, type CardTrack, type CardUse,
} from '../../../packages/atlas-host/src/sheets/cardPlay';

const HOPE: CardTrack = { key: 'hope', label: 'Hope', max: 6, counts: 'down', of: 'hope' };
const HP: CardTrack = { key: 'hp', label: 'Hit Points', max: 5, counts: 'down', of: 'hp' };
const STRESS: CardTrack = { key: 'stressfield', label: 'Stress', max: 6, counts: 'up', of: 'stress' };
const use = (over: Partial<CardUse>): CardUse => ({ id: 'u', name: 'Tide', cost: [], gain: [], ...over });
const WAYFARER = use({ id: 'way', name: 'Wayfarer', cost: [{ of: 'stress', amount: 1 }], experience: 2 });
const play = (over: Partial<CardPlay> = {}): CardPlay => ({
  tracks: [HOPE, HP, STRESS], bonuses: [{ name: 'Old sailor', value: 2, experience: true }, { name: 'Cook', value: 3, experience: true }, { name: 'Lucky coin', value: 1 }], uses: [WAYFARER], duality: true, ...over,
});

describe('the values a hero keeps', () => {
  it('start full where they say what is left, and empty where they say what is marked', () => {
    expect([keptOf(HOPE, undefined), keptOf(HP, { marks: {} }), keptOf(STRESS, undefined)]).toEqual([6, 5, 0]);
    expect(keptOf(HOPE, { marks: { hope: 40 } })).toBe(6);
    expect([payable(HOPE, { marks: { hope: 2 } }), payable(HP, { marks: { hp: 2 } }), payable(STRESS, { marks: { stressfield: 2 } })]).toEqual([2, 2, 4]);
  });

  it('move the right way when something is gained or cleared, and stay full once full', () => {
    expect([gained(HOPE, { marks: { hope: 2 } }, 1), gained(HOPE, undefined, 1)]).toEqual([3, 6]);
    expect([gained(STRESS, { marks: { stressfield: 2 } }, 1), gained(STRESS, undefined, 1)]).toEqual([1, 0]);
    // Marked Hit Points kept as what is left: clearing one gives one back.
    expect(gained(HP, { marks: { hp: 2 } }, 2)).toBe(4);
  });

  it('a track players may only see pays for nothing', () => {
    expect(trackFor(play({ tracks: [{ ...HOPE, fixed: true }] }), 'hope')).toBeUndefined();
  });
});

describe('using an ability', () => {
  it('pays first, then gains, on every track it names', () => {
    expect(settleUse(play(), use({ cost: [{ of: 'hope', amount: 3 }] }), undefined)).toEqual({ marks: { hope: 3 } });
    expect(settleUse(play(), use({ cost: [{ of: 'stress', amount: 1 }], gain: [{ of: 'hope', amount: 1 }] }), { marks: { hope: 1 } })).toEqual({ marks: { stressfield: 1, hope: 2 } });
    expect(settleUse(play(), use({ gain: [{ of: 'hp', amount: 0, dice: '1d4' }] }), { marks: { hp: 1 } }, 1, [3])).toEqual({ marks: { hp: 4 } });
    // What no track counts is left to the table.
    expect(settleUse(play(), use({ cost: [{ of: 'favor', amount: 1 }] }), undefined)).toEqual({ marks: {} });
  });

  it('is refused where not enough is left, or its limit is used up', () => {
    expect(settleUse(play(), use({ cost: [{ of: 'hope', amount: 3 }] }), { marks: { hope: 2 } })).toEqual({ refused: { reason: 'short', of: 'hope' } });
    expect(settleUse(play(), use({ cost: [{ of: 'stress', amount: 1 }] }), { marks: { stressfield: 6 } })).toEqual({ refused: { reason: 'short', of: 'stress' } });
    const twice = use({ limit: { id: 'u', times: 2, per: 'rest' } });
    expect([usedUp(twice, { marks: {}, used: { u: 1 } }), usedUp(twice, { marks: {}, used: { u: 2 } })]).toEqual([false, true]);
    expect(settleUse(play(), twice, { marks: {}, used: { u: 2 } })).toEqual({ refused: { reason: 'used' } });
  });

  it('costs as many as the player picks where the text leaves it to them, and no more than they have', () => {
    const any = use({ cost: [{ of: 'hope', amount: 0, any: true }], damage: { dice: '1d6', type: 'magic', times: 'spent' } });
    expect(mostOf(play(), any, { marks: { hope: 4 } })).toBe(4);
    expect(mostOf(play(), use({ cost: [{ of: 'hope', amount: 3, any: true }] }), { marks: { hope: 4 } })).toBe(3);
    expect(mostOf(play(), use({ cost: [{ of: 'hope', amount: 3 }] }), undefined)).toBeNull();
    expect(settleUse(play(), any, { marks: { hope: 4 } }, 3)).toEqual({ marks: { hope: 1 } });
    expect(diceOf(play(), any, undefined, { amount: 3 })).toBe('3d6');
    expect(useText(play(), any, undefined, 3)).toBe('Spend 3 Hope \u00b7 3d6 magic damage');
  });
});

describe('a roll with something added', () => {
  it('costs a Hope for each Experience, and nothing for another bonus', () => {
    expect(settleBonuses(play(), ['Old sailor', 'Lucky coin'], false, undefined)).toEqual({ marks: { hope: 5 }, bonuses: [expect.objectContaining({ value: 2 }), expect.objectContaining({ value: 1 })] });
    expect(settleBonuses(play(), ['Old sailor', 'Cook'], false, { marks: { hope: 1 } })).toEqual({ refused: { reason: 'short', of: 'hope' } });
    expect(settleBonuses(play(), ['Old sailor', 'Old sailor', 'Nobody'], false, undefined)).toMatchObject({ marks: { hope: 5 } });
  });

  it("is paid for the hero's own way where they have one, which counts the Experience more than once", () => {
    expect(settleBonuses(play(), ['Old sailor', 'Lucky coin'], true, undefined)).toEqual({ marks: { stressfield: 1 }, bonuses: [expect.objectContaining({ value: 4 }), expect.objectContaining({ value: 1 })] });
    expect(bonusesText(play(), ['Old sailor', 'Lucky coin'], true)).toBe('+4 Old sailor, +1 Lucky coin \u00b7 mark a Stress');
    expect(bonusesText(play(), ['Old sailor', 'Cook'], false)).toBe('+2 Old sailor, +3 Cook \u00b7 spend 2 Hope');
    expect(bonusesText(play(), [], false)).toBe('');
    expect(useText(play(), WAYFARER, undefined)).toBe('Mark a Stress \u00b7 next Experience \u00d72');
  });

  it("names each bonus as Atlas's dice take a name: words, 24 characters at most", () => {
    expect(withBonuses('+2', [{ name: 'Old sailor', value: 2 }, { name: 'Bad leg', value: -1 }])).toBe('+2+2[Old sailor]-1[Bad leg]');
    expect(withBonuses('2d12', [{ name: 'Captain\u2019s (first) mate, of the \u201cGull\u201d', value: 3 }])).toBe("2d12+3[Captain's first mate of]");
    expect(withBonuses('+0', [{ name: '\u2026', value: 1 }])).toBe('+0+1');
  });

  it('is one the game adds its dice to, or that has them', () => {
    expect(['+2', '-1', '2d12+3', 'd20+5', '1d20'].map(isCheck)).toEqual([true, true, true, true, true]);
    expect(['1d6+3', '2d6', '12', '2d120', 'd200'].map(isCheck)).toEqual([false, false, false, false, false]);
  });
});

describe('damage', () => {
  const blade = use({ damage: { dice: '1d8+2', type: 'physical', times: 'proficiency' } });
  it("has as many dice as the hero's Proficiency: what the token's track holds once marked, else the note's number", () => {
    const hero = play({ proficiency: { base: 2, key: 'proficiency' } });
    expect([proficiencyOf(hero, undefined), proficiencyOf(hero, { marks: { proficiency: 0 } }), proficiencyOf(hero, { marks: { proficiency: 3 } }), proficiencyOf(play(), undefined)]).toEqual([2, 2, 3, 1]);
    expect(diceOf(hero, blade, { marks: { proficiency: 3 } })).toBe('3d8+2');
    expect(useText(hero, blade, undefined)).toBe('2d8+2 physical damage');
  });

  it('goes by the spellcasting trait or the tier where its text says so, and is none without them', () => {
    expect(diceOf(play({ spellcast: 3 }), use({ damage: { dice: '1d6', times: 'spellcast' } }), undefined)).toBe('3d6');
    expect(diceOf(play(), use({ damage: { dice: '1d6', times: 'spellcast' } }), undefined)).toBeNull();
    expect(diceOf(play({ tier: 2 }), use({ damage: { dice: '1d4', times: 'tier', other: true } }), undefined)).toBe('2d4');
    expect(diceOf(play(), use({}), undefined)).toBeNull();
  });

  it('of a critical hit adds the most its dice can show', () => {
    expect(diceOf(play({ proficiency: { base: 2 } }), blade, undefined, { critical: true })).toBe('2d8+2+16[Critical]');
    expect(diceOf(play(), use({ damage: { dice: '1d4', other: true } }), undefined, { critical: true })).toBe('1d4');
  });
});

describe('dice that differ', () => {
  const KEEPS: CardKeep[] = [
    { id: 'shell', name: 'Lucky Shell', as: 'number', label: 'Your number', least: 1, most: 12 }, { id: 'wave', name: 'Wave', as: 'die', label: 'Wave Die', least: 4, most: 20, start: 4 },
    { id: 'salt', name: 'Salt Eater', as: 'switch', label: 'On your damage', least: 0, most: 1, start: 0, rules: { again: 2 } }, { id: 'pearls', name: 'Pearls', as: 'count', label: 'Tokens', least: 0, most: 20, start: 0 },
  ];
  const kept = play({ keeps: KEEPS, proficiency: { base: 2 } });
  const oar = use({ weapon: 'Oar', damage: { dice: '1d8+1d6+1', times: 'proficiency', type: 'physical', rules: { ones: 6 } } });

  it('of a weapon with two sizes all grow with the Proficiency, and all count for a critical hit', () => {
    expect(rolledDice(kept, oar, undefined, { critical: true })).toEqual({ count: 2, sides: 8, more: [{ count: 2, sides: 6 }], added: [{ value: 1 }, { value: 28, name: 'Critical' }], rules: { ones: 6 } });
    expect(diceOf(kept, oar, undefined)).toBe('2d8+2d6+1');
  });

  it('follow the rules of the weapon and of what is switched on, and are said beside the button', () => {
    expect(rolledDice(kept, oar, { marks: {}, kept: { salt: 1 } })?.rules).toEqual({ ones: 6, again: 2 });
    expect(rulesText(kept, oar, { marks: {}, kept: { salt: 1 } })).toBe('1 to 2 rolled again \u00b7 a 1 counts as 6');
    expect(rulesText(kept, use({ damage: { dice: '1d12', rules: { extra: 1, more: 'once' } } }), undefined)).toBe('one die more, the lowest out \u00b7 the highest face brings another die');
    expect(rulesText(kept, use({ damage: { dice: '1d6', other: true } }), { marks: {}, kept: { salt: 1 } })).toBe('');
  });

  it('get what was paid for ahead: a Fear Die added to any damage, other dice only to the weapon', () => {
    expect(diceOf(kept, oar, { marks: {}, next: { fear: 9, die: 12, weapon: 'Oar' } })).toBe('2d12+2d6+1+9[Fear Die]');
    expect(diceOf(kept, use({ weapon: 'Net', damage: { dice: '1d4' } }), { marks: {}, next: { die: 12, weapon: 'Oar' } })).toBe('1d4');
    // A die for an ability is no damage.
    expect(diceOf(kept, use({ damage: { dice: '1d6', other: true } }), { marks: {}, next: { fear: 9 } })).toBe('1d6');
  });

  it('are of the size the hero keeps where they are rolled on and on', () => {
    const wave = use({ chain: true, keep: 'wave', damage: { dice: '1d4' }, cost: [{ of: 'stress', amount: 1 }], when: { after: 'damage', melee: true } });
    expect(useText(kept, wave, { marks: {}, kept: { wave: 8 } })).toBe('Mark a Stress \u00b7 roll d8s until one is lower');
    expect(whenText(kept, wave, undefined)).toBe('after a damage roll');
  });

  it('that a number is looked for on say which', () => {
    const shell = use({ keep: 'shell', gain: [{ of: 'hope', amount: 1 }], when: { after: 'duality', die: 'either', shows: 'kept' } });
    expect([whenText(kept, shell, undefined), whenText(kept, shell, { marks: {}, kept: { shell: 8 } })]).toEqual(['on your number', 'on an 8']);
    expect(whenText(kept, use({ when: { after: 'duality', die: 'fear', shows: 9 } }), undefined)).toBe('on a 9 on the Fear Die');
    expect(whenText(kept, use({ when: { after: 'duality', trait: 'agility' } }), undefined)).toBe('after an Agility roll');
  });

  it('are kept as numbers that fit what they are, from where they start', () => {
    const [shell, wave, salt] = KEEPS;
    expect([keptNumber(kept, undefined, 'shell'), keptNumber(kept, undefined, 'wave'), keptNumber(kept, { marks: {}, kept: { shell: 7 } }, 'shell')]).toEqual([null, 4, 7]);
    expect([fitsKeep(shell!, 12), fitsKeep(shell!, 13), fitsKeep(shell!, 1.5), fitsKeep(wave!, 7), fitsKeep(wave!, 8), fitsKeep(salt!, 1)]).toEqual([true, false, false, false, true, true]);
    expect(choicesOfKeep(wave!)).toEqual([4, 6, 8, 10, 12, 20]);
  });
});

describe('what the player reads', () => {
  it('says what a button does', () => {
    expect(useText(play(), use({ cost: [{ of: 'armor', amount: 1 }] }), undefined)).toBe('Mark an Armor Slot');
    expect(useText(play(), use({ cost: [{ of: 'stress', amount: 1 }], gain: [{ of: 'hope', amount: 2 }] }), undefined)).toBe('Mark a Stress, gain 2 Hope');
    expect(useText(play(), use({ roll: { name: 'Spellcast', bonus: 2, difficulty: 13 } }), undefined)).toBe('Spellcast +2 vs 13');
    expect(useText(play(), use({ roll: { name: 'Agility', bonus: -1, reaction: true } }), undefined)).toBe('Reaction: Agility -1');
    expect(useText(play(), use({ cost: [{ of: 'hope', amount: 1 }], advantage: true }), undefined)).toBe('Spend a Hope \u00b7 advantage');
    expect(useText(play(), use({}), undefined)).toBe('Use');
    expect([limitText({ times: 1, per: 'long-rest' }), limitText({ times: 2, per: 'session' }), limitText({ times: 3, per: 'rest' })]).toEqual(['once per long rest', 'twice per session', '3 times per rest']);
  });

  it('says why something could not be done', () => {
    expect(refusalText({ reason: 'short', of: 'hope' })).toBe('Not enough Hope.');
    expect(refusalText({ reason: 'short', of: 'stress' })).toBe('No Stress left to mark.');
    for (const reason of ['used', 'not-held', 'busy', 'no'] as const) expect(refusalText({ reason })).toMatch(/\.$/);
  });
});

describe('what is taken from the other side', () => {
  it('is a card a page can draw', () => {
    expect(isCardPlay(play({ proficiency: { base: 1, key: 'proficiency' }, spellcast: 2, tier: 1 }))).toBe(true);
    expect(isCardPlay(play({ tracks: [{ ...HOPE, max: 1e9 }] }))).toBe(false);
    expect(isCardPlay(play({ tracks: [{ ...HOPE, counts: 'sideways' as never }] }))).toBe(false);
    expect(isCardPlay(play({ uses: [use({ damage: { dice: 'rm -rf' } })] }))).toBe(false);
    expect(isCardPlay(play({ uses: [use({ cost: [{ of: 'gold' as never, amount: 1 }] })] }))).toBe(false);
    expect(isCardPlay(play({ bonuses: [{ name: 'x'.repeat(121), value: 1 }] }))).toBe(false);
    expect(isCardPlay({ tracks: [], bonuses: [] })).toBe(false);
  });

  it('is an ability that looks at dice, as far as it says so in words the page knows', () => {
    const looks = (over: Partial<CardUse>): boolean => isCardPlay(play({ uses: [use(over)] }));
    expect(looks({ when: { after: 'attack', only: 'success' }, damage: { dice: '1d6', other: true }, results: [{ least: 1, most: 1, text: 'Mark a Stress.', options: [{ cost: [{ of: 'stress', amount: 1 }], gain: [] }] }] })).toBe(true);
    expect(looks({ damage: { dice: '1d8+1d6+2', rules: { ones: 'most', more: 'again', tells: { shows: 'most', text: 'The target falls.' } } }, weapon: 'Oar', melee: true })).toBe(true);
    expect(looks({ when: { after: 'breakfast' as never } })).toBe(false);
    expect(looks({ again: { of: 'everything' as never } })).toBe(false);
    expect(looks({ damage: { dice: '1d8', rules: { ones: 'lots' as never } } })).toBe(false);
    expect(isCardPlay(play({ keeps: [{ id: 'a', name: 'A', as: 'number', label: 'Your number', least: 1, most: 12 }] }))).toBe(true);
    expect(isCardPlay(play({ keeps: [{ id: 'a', name: 'A', as: 'colour' as never, label: 'Your number', least: 1, most: 12 }] }))).toBe(false);
  });

  it('is where a roll came from, or the number to keep', () => {
    expect([isRollFrom({ tokenId: 'a', use: 'oar', critical: true }), isRollFrom({ use: 'oar' }), isRollFrom({ tokenId: 'a', again: 5 })]).toEqual([true, false, false]);
    expect([isSheetPlay({ kind: 'keep', keep: 'shell', value: 7 }), isSheetPlay({ kind: 'keep', keep: 'shell', value: '7' }), isSheetPlay({ kind: 'use', use: 'oar', roll: 'r1', dice: [0, 2] }), isSheetPlay({ kind: 'use', use: 'oar', dice: [-1] })]).toEqual([true, false, true, false]);
  });

  it('is something a player can do on it', () => {
    const good: unknown[] = [
      { kind: 'mark', values: { hope: 3 } }, { kind: 'use', use: 'tide' }, { kind: 'use', use: 'tide', amount: 2, side: 'advantage', with: { bonuses: ['Cook'], boost: true }, critical: true }, { kind: 'use', use: 'tide', reaction: true }, { kind: 'again', use: 'tide' },
    ];
    const bad: unknown[] = [
      null, 'mark', { kind: 'mark' }, { kind: 'mark', values: { hope: -1 } }, { kind: 'mark', values: { hope: 1.5 } }, { kind: 'mark', values: Object.fromEntries(Array.from({ length: 41 }, (_, n) => [`k${n}`, 1])) },
      { kind: 'use' }, { kind: 'use', use: 'tide', amount: 0 }, { kind: 'use', use: 'tide', side: 'both' }, { kind: 'use', use: 'tide', critical: 'yes' }, { kind: 'use', use: 'tide', reaction: 1 }, { kind: 'again' }, { kind: 'delete', use: 'tide' },
    ];
    expect(good.map(isSheetPlay)).toEqual(good.map(() => true));
    expect(bad.map(isSheetPlay)).toEqual(bad.map(() => false));
    expect([isRollWith({ bonuses: ['Cook'] }), isRollWith({ bonuses: Array.from({ length: 11 }, () => 'Cook') }), isRollWith({ bonuses: 'Cook' })]).toEqual([true, false, false]);
  });

  it('is a state or a refusal it knows', () => {
    expect([isCardState({ marks: { hope: 2 }, used: { tide: 1 } }), isCardState({ marks: { hope: 'all' } }), isCardState({ used: {} })]).toEqual([true, false, false]);
    expect([isPlayRefusal({ reason: 'short', of: 'hope' }), isPlayRefusal({ reason: 'short' }), isPlayRefusal({ reason: 'later' })]).toEqual([true, false, false]);
  });
});
