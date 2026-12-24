import { describe, expect, it } from 'vitest';
import { abilityUses, sentencesOf, type AbilityUse } from '../../../packages/atlas-host/src/sheets/abilityText';

// Every ability here was made up for these tests, in the set phrases the game's texts use.
const only = (text: string): AbilityUse => {
  const uses = abilityUses(text);
  expect(uses).toHaveLength(1);
  return uses[0]!;
};
const costs = (text: string) => abilityUses(text).flatMap((use) => use.cost.map(({ of, amount }) => `${amount} ${of}`));

describe("what an ability's words say it does", () => {
  it('reads what the player spends, marks, gains and clears, one button for each choice', () => {
    expect(only('Spend 2 Hope to paint the sky green until dawn.')).toEqual({ cost: [{ of: 'hope', amount: 2 }], gain: [] });
    expect(only('You can mark an Armor Slot to hold the ferry steady.').cost).toEqual([{ of: 'armor', amount: 1 }]);
    expect(only('Mark two Stress to gain a Hope.')).toEqual({ cost: [{ of: 'stress', amount: 2 }], gain: [{ of: 'hope', amount: 1 }] });
    expect(abilityUses('When the bell rings, gain a Hope or clear a Stress.').map((use) => use.gain)).toEqual([[{ of: 'hope', amount: 1 }], [{ of: 'stress', amount: 1 }]]);
    expect(only('Clear 1d4 Hit Points.').gain).toEqual([{ of: 'hp', amount: 0, dice: '1d4' }]);
    expect(only('Spend up to 3 Hope to call that many gulls.').cost).toEqual([{ of: 'hope', amount: 3, any: true }]);
    expect(only('Spend any number of Hope to call that many gulls.').cost).toEqual([{ of: 'hope', amount: 0, any: true }]);
  });

  it('leaves to the text what others pay or get, and what is only spoken of', () => {
    for (const text of [
      'The target must mark a Stress.', 'All allies who hear the song clear a Stress.', 'Force the guard to mark 2 Stress.', 'When you mark a Stress, the lamp goes out.',
      'If you would mark a Hit Point, the shell cracks in your place.', 'Clear 2 Stress on an ally.', 'The Hope Die glows.', 'You carry a lamp.',
    ]) expect(costs(text), text).toEqual([]);
    expect(abilityUses('The target must make an Agility Reaction Roll (12).')).toEqual([]);
  });

  it('counts a limit towards what it is about: the same sentence, else the next thing paid, else a button of its own', () => {
    expect(only('Once per rest, spend a Hope to wake a statue.')).toMatchObject({ cost: [{ of: 'hope' }], limit: { times: 1, per: 'rest' } });
    expect(only('Once per scene, you may call the tide. Spend a Hope to do so.')).toMatchObject({ cost: [{ of: 'hope' }], limit: { times: 1, per: 'scene' } });
    expect(only('Twice per session, you know the way home.')).toEqual({ cost: [], gain: [], limit: { times: 2, per: 'session' } });
    expect(only('Once per long rest, gain a Hope.').limit).toEqual({ times: 1, per: 'long-rest' });
    const both = abilityUses('Three times per rest, gain a Hope or clear a Stress.');
    expect(both.map((use) => use.limit)).toEqual([{ times: 3, per: 'rest' }, { times: 3, per: 'rest' }]);
  });

  it('reads rolls with their trait and difficulty, and which are reactions', () => {
    expect(only('Make a Spellcast Roll (14) to lift the gate.').roll).toEqual({ trait: 'spellcast', difficulty: 14 });
    expect(only('Make a Strength Roll to hold the door.').roll).toEqual({ trait: 'strength' });
    expect(only('Make a Spellcast Roll against a target within Far range.').roll).toEqual({ trait: 'spellcast', attack: true });
    expect(only('Make a Finesse Reaction Roll (11) to keep your hat.').roll).toEqual({ trait: 'finesse', difficulty: 11, reaction: true });
  });

  it('reads damage, how many dice it has, and what else is rolled', () => {
    expect(only('On a success, deal d8+2 magic damage using your Proficiency.').damage).toEqual({ dice: '1d8+2', type: 'magic', times: 'proficiency' });
    expect(only('On a success, the wave deals 2d10 physical damage.').damage).toEqual({ dice: '2d10', type: 'physical' });
    expect(only('Your oar has Melee range, and deals d8 + d6 physical damage using your Proficiency.').damage).toEqual({ dice: '1d8+1d6', type: 'physical', times: 'proficiency' });
    expect(only('Spend any number of Hope and roll a number of d6s equal to the Hope spent. The target takes that much magic damage.')).toMatchObject({
      cost: [{ of: 'hope', any: true }], damage: { dice: '1d6', times: 'spent' },
    });
    expect(only('Roll a number of d4s equal to your tier to see how far the raft drifts.').damage).toEqual({ dice: '1d4', times: 'tier', other: true });
  });

  it('knows a price that brings advantage, and one paid for an Experience in place of a Hope', () => {
    expect(only('Spend a Hope to gain advantage on a roll about boats.').advantage).toBe(true);
    expect(only('When you Utilize an Experience at sea, you can mark a Stress instead of spending a Hope. If you do, triple your Experience modifier.')).toEqual({
      cost: [{ of: 'stress', amount: 1 }], gain: [], experience: 3, when: { after: 'experience' },
    });
  });

  it('ends a sentence where one ends, not within dice or a difficulty', () => {
    expect(sentencesOf('Roll 1d6. Then rest (12). \u2018Go\u2019 is said.')).toEqual(['Roll 1d6.', 'Then rest (12).', "'Go' is said."]);
  });
});
