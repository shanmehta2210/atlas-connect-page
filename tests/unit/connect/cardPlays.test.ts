import { describe, expect, it } from 'vitest';
import { dropHidden, findPlays, readyTabs, stillShows } from '../../../src/connect/cardPlays';

const root = (...parts: string[]): HTMLElement => {
  const element = createDiv();
  element.innerHTML = parts.join('');
  return element;
};
/** A row of boxes as Atlas draws one, for no token yet. */
const track = (prop: string, label: string, max: number, now: number): string =>
  `<div class="atlas-sb-item" data-block="track" data-prop="${prop}" data-block-id="b-${prop}"><span class="atlas-sb-label">${label}</span>`
  + `<span class="atlas-sb-track-value"><span class="atlas-sb-track-boxes" role="meter" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${now}"></span></span></div>`;
const stat = (label: string, value: string): string => `<div class="atlas-sb-item" data-block="stat" data-prop="${label.toLowerCase()}"><span class="atlas-sb-label">${label}</span><span class="atlas-sb-value">${value}</span></div>`;
const trait = (label: string, value: string): string => `<div class="atlas-sb-metric__number" data-prop="${label.toLowerCase()}"><span class="atlas-sb-label">${label}</span><span class="atlas-sb-value"><a data-formula="${value}">${value}</a></span></div>`;
const ability = (name: string, text: string): string =>
  `<div class="atlas-sb-item" data-block="entries"><div class="atlas-sb-entries"><div class="atlas-sb-trait"><span class="atlas-sb-trait-name">${name}.</span><span class="atlas-sb-markdown">${text}</span></div></div></div>`;
const experience = (name: string, bonus: string): string => `<span data-bonus-id="${name}" data-roll-name="${name}"><span class="atlas-sb-arm" role="switch"></span>${name} <a data-formula="${bonus}">${bonus}</a></span>`;
const table = (headings: string[], ...rows: string[][]): string =>
  `<div data-block="scores"><table><tr>${headings.map((text, column) => `<th data-table-row="-1" data-table-col="${column}">${text}</th>`).join('')}</tr>`
  + `${rows.map((row, at) => `<tr>${row.map((text, column) => `<td data-table-row="${at}" data-table-col="${column}">${text}</td>`).join('')}</tr>`).join('')}</table></div>`;

const number = (key: string, counts: 'up' | 'down', more: object = {}) => ({ key, label: key, type: 'number', tracks: { counts }, ...more });
const TEMPLATE = { fields: [number('hope', 'down'), number('hit_point', 'down'), number('stress_field', 'up'), number('proficiency', 'up'), number('luck', 'up')], players: { luck: 'read' }, layout: { blocks: [] } };
const TRAITS = [trait('AGI', '+0'), trait('STR', '-1'), trait('FIN', '+1'), trait('INS', '+1'), trait('PRE', '+0'), trait('KNO', '+2')].join('');
const HERO = [track('hope', 'Hope', 6, 6), track('hit_point', 'Hit Points', 5, 5), track('stress_field', 'Stress', 6, 0), track('proficiency', 'Proficiency', 1, 0), TRAITS, stat('Spellcast Trait', 'Knowledge'), stat('Level', '3')];
const uses = (element: Element): string[] => [...element.querySelectorAll<HTMLElement>('[data-connect-uses]')].map((holder) => holder.dataset.connectUses ?? '');

describe('what a player can do on a card', () => {
  it('finds the tracks the token keeps, with what the texts call them, and marks them in the card', () => {
    const card = root(...HERO, track('luck', 'Luck', 3, 0));
    const play = findPlays(card, TEMPLATE)!;
    expect(play.tracks).toEqual([
      { key: 'hope', label: 'Hope', max: 6, counts: 'down', of: 'hope' }, { key: 'hitpoint', label: 'Hit Points', max: 5, counts: 'down', of: 'hp' },
      { key: 'stressfield', label: 'Stress', max: 6, counts: 'up', of: 'stress' }, { key: 'proficiency', label: 'Proficiency', max: 1, counts: 'up' },
      { key: 'luck', label: 'Luck', max: 3, counts: 'up', fixed: true },
    ]);
    expect([...card.querySelectorAll<HTMLElement>('[data-connect-track]')].map((row) => row.dataset.connectTrack)).toEqual(['hope', 'hitpoint', 'stressfield', 'proficiency', 'luck']);
    expect(play).toMatchObject({ duality: true, spellcast: 2, tier: 2, proficiency: { base: 1, key: 'proficiency' } });
  });

  it('makes a death move from a hero\u2019s sheet, by its level, and from no creature\u2019s', () => {
    expect(findPlays(root(...HERO), TEMPLATE)).toMatchObject({ deaths: true, level: 3 });
    expect(findPlays(root(...HERO.filter((part) => !part.includes('Level'))), TEMPLATE)?.level).toBeUndefined();
    expect(findPlays(root(...HERO.filter((part) => !part.includes('Hit Points'))), TEMPLATE)?.deaths).toBeUndefined();
    expect(findPlays(root(track('hit_point', 'Hit Points', 5, 5)), TEMPLATE)?.deaths).toBeUndefined();
  });

  it('leaves alone what the template keeps no value of, or shows the other way round', () => {
    expect(findPlays(root(track('armor', 'Armor', 4, 4), track('hope', 'Hope', 6, 2)), TEMPLATE)).toBeUndefined();
    expect(findPlays(root(...HERO), null)).toBeUndefined();
    expect(findPlays(root('<p>Nothing here</p>'), TEMPLATE)).toBeUndefined();
  });

  it('makes one switch of each Experience, without a dice link in it, and takes away one that cannot be added', () => {
    const card = root(`<div data-block="section"><h4 class="atlas-sb-section-heading">Experiences</h4>${experience('Old sailor', '+2')}, ${experience('Wild', '1d4')}</div>`, `<div>${experience('Blessing', '+1')}</div>`);
    expect(findPlays(card, TEMPLATE)?.bonuses).toEqual([{ name: 'Old sailor', value: 2, experience: true }, { name: 'Blessing', value: 1 }]);
    const [sailor, wild, blessing] = card.querySelectorAll('[data-bonus-id]');
    expect([sailor?.querySelector('[data-formula]'), sailor?.textContent]).toEqual([null, 'Old sailor +2']);
    expect([wild?.querySelector('.atlas-sb-arm'), wild?.hasAttribute('data-connect-bonus')]).toEqual([null, false]);
    expect(blessing?.querySelector('[data-formula]')).not.toBeNull();
  });

  it('puts the buttons of an ability right after the paragraph that says them, named by its bold words', () => {
    const card = root(...HERO, ability('Deep Dive', '<strong>Plunge:</strong> Spend 2 Hope to hold your breath.<p><strong>Surface:</strong> Make a Spellcast Roll (13). Once per rest on a success, you can clear a Stress.</p>'));
    const play = findPlays(card, TEMPLATE)!;
    expect(play.uses.map(({ id, name }) => [id, name])).toEqual([['plunge', 'Plunge'], ['surface', 'Surface'], ['surface~2', 'Surface']]);
    expect(play.uses[1]).toMatchObject({ roll: { name: 'Spellcast', bonus: 2, difficulty: 13 } });
    expect(play.uses[2]).toMatchObject({ gain: [{ of: 'stress', amount: 1 }], limit: { times: 1, per: 'rest' } });
    expect(uses(card)).toEqual(['plunge', 'surface surface~2']);
    expect(card.querySelector('p')?.lastElementChild?.getAttribute('data-connect-uses')).toBe('surface surface~2');
  });

  it("gives a weapon its attack and its damage, by the row's trait, and drops links that say the same", () => {
    const gear = table(['Weapon', 'Trait & Range', 'Damage Dice & Type', 'Feature'], ['Harpoon', 'Finesse / Far', '<a data-formula="d8+2">d8+2</a> phy', 'Barbed: On a hit, you can mark a Stress to hold on to the target.'], ['Lantern', '', '', '']);
    const card = root(...HERO, gear);
    const play = findPlays(card, TEMPLATE)!;
    expect(play.uses).toEqual([
      { id: 'harpoon', name: 'Harpoon', weapon: 'Harpoon', cost: [], gain: [], roll: { name: 'Attack', bonus: 1, attack: true, trait: 'finesse' } },
      { id: 'harpoon~2', name: 'Harpoon', weapon: 'Harpoon', cost: [], gain: [], damage: { dice: '1d8+2', type: 'physical', times: 'proficiency' } },
      { id: 'barbed', name: 'Barbed', weapon: 'Harpoon', cost: [{ of: 'stress', amount: 1 }], gain: [] },
    ]);
    expect(card.querySelector('td a')?.getAttribute('data-connect-use')).toBe('harpoon~2');
    expect(card.querySelector('td [data-formula]')).toBeNull();
  });

  it('reads how the dice of a weapon behave, in Melee or not, and each size of them', () => {
    const gear = table(['Weapon', 'Trait & Range', 'Damage', 'Feature'],
      ['Oar', 'Strength / Melee', 'd8+d6 phy', 'Splintered: When you roll a 1 on a damage die, it deals 6 damage instead.'],
      ['Net', 'Finesse / Close', '2d4+1 phy', 'Tangled: After you make an attack, roll a d6. On a result of 1, you must mark a Stress to fold it.']);
    const card = root(...HERO, gear);
    const [attack, damage, , net, tangled] = findPlays(card, TEMPLATE)!.uses;
    expect([attack, damage]).toEqual([
      expect.objectContaining({ weapon: 'Oar', melee: true, roll: expect.objectContaining({ trait: 'strength', attack: true }) }),
      expect.objectContaining({ weapon: 'Oar', melee: true, damage: { dice: '1d8+1d6', type: 'physical', times: 'proficiency', rules: { ones: 6 } } }),
    ]);
    // Dice written out by the number are the weapon's own, whatever the hero's Proficiency.
    expect(net?.damage).toEqual({ dice: '2d4+1', type: 'physical' });
    expect(tangled).toMatchObject({
      name: 'Tangled', weapon: 'Net', when: { after: 'attack' }, damage: { dice: '1d6', other: true },
      results: [{ least: 1, most: 1, text: 'You must mark a Stress to fold it.', options: [{ cost: [{ of: 'stress', amount: 1 }], gain: [] }] }],
    });
  });

  it('puts the number a hero keeps beside the ability that looks for it, a switch beside one that changes their damage', () => {
    const card = root(...HERO,
      ability('Lucky Shell', 'Choose a number between 1 and 12. When you roll that number on a Duality Die, gain a Hope or clear a Stress.</p><p>You can change this number when you take a long rest.'),
      ability('Salt Eater', 'When you roll your damage dice at sea, you can reroll any 1s or 2s.'), ability('Quiet Tide', 'Mark a Stress to breathe.'));
    const play = findPlays(card, TEMPLATE)!;
    expect(play.keeps).toEqual([
      expect.objectContaining({ id: 'lucky-shell', name: 'Lucky Shell', as: 'number', least: 1, most: 12 }),
      expect.objectContaining({ id: 'salt-eater', name: 'Salt Eater', as: 'switch', rules: { again: 2 } }),
    ]);
    expect(play.uses.filter((use) => use.name === 'Lucky Shell')).toEqual([
      expect.objectContaining({ keep: 'lucky-shell', gain: [{ of: 'hope', amount: 1 }], when: { after: 'duality', die: 'either', shows: 'kept' } }),
      expect.objectContaining({ keep: 'lucky-shell', gain: [{ of: 'stress', amount: 1 }] }),
    ]);
    const holders = [...card.querySelectorAll('[data-connect-keep]')];
    expect(holders.map((holder) => holder.getAttribute('data-connect-keep'))).toEqual(['lucky-shell', 'salt-eater']);
    // Its number stands before its buttons.
    expect(holders[0]!.nextElementSibling?.getAttribute('data-connect-uses')).toBe('lucky-shell lucky-shell~2');
  });

  it('gives a card of another game its boxes and switches, and no buttons of rules it does not have', () => {
    const card = root(track('stress_field', 'Exhaustion', 6, 0), ability('Second Breath', 'Mark a Stress to go on.'), stat('Level', '3'));
    expect(findPlays(card, TEMPLATE)).toEqual({ tracks: [{ key: 'stressfield', label: 'Exhaustion', max: 6, counts: 'up', of: 'stress' }], bonuses: [], uses: [] });
    expect(uses(card)).toEqual([]);
  });
});

describe('what a card keeps from players', () => {
  it('is taken off it, with the headings, sections and lines that leaves empty', () => {
    const card = root(
      '<div data-block="section" data-block-id="s1"><h4 class="atlas-sb-section-heading">Rests</h4><div class="atlas-sb-item" data-block="stat" data-block-id="rests"></div></div>',
      '<div data-block="divider"></div><div data-block="divider"></div>', '<div class="atlas-sb-item" data-block="stat" data-block-id="tier"></div>',
    );
    dropHidden(card, { fields: [{ key: 'max_rests', type: 'number' }], players: { max_rests: 'hidden' }, layout: { blocks: [{ id: 'rests', type: 'property', field: 'max_rests' }] } });
    expect([...card.children].map((part) => part.getAttribute('data-block'))).toEqual(['divider', 'stat']);
  });

  it('turns tabs into parts the page can open, without the ones nothing is left in', () => {
    const tab = (name: string, on: boolean): string => `<button type="button" role="tab" aria-selected="${on}" aria-controls="p-${name}" data-sb-tab-for="${name}">${name}</button>`;
    const panel = (name: string, inside: string): string => `<div role="tabpanel" id="p-${name}">${inside}</div>`;
    const item = '<div class="atlas-sb-item" data-block="text"></div>';
    const card = root(`<div role="tablist">${tab('gone', true)}${tab('cards', false)}${tab('kin', false)}</div>`, panel('gone', ''), panel('cards', item), panel('kin', item));
    readyTabs(card);
    expect(card.querySelector('button')).toBeNull();
    expect([...card.querySelectorAll<HTMLElement>('[data-connect-tab]')].map((element) => [element.dataset.connectTab, element.getAttribute('aria-selected')])).toEqual([['cards', 'true'], ['kin', 'false']]);
    expect([...card.querySelectorAll<HTMLElement>('[data-connect-panel]')].map((element) => element.hidden)).toEqual([false, true]);
  });
});

describe('what a template hides from players', () => {
  const template = { fields: [{ key: 'secret', label: 'Secret', type: 'text' }, { key: 'notes', label: 'Notes', type: 'text' }], players: { secret: 'hidden' }, layout: { blocks: [{ id: 'b1', type: 'text', field: 'secret' }] } };
  const note = { secret: 'The heir of **Venn**', notes: 'A baker' };

  it('is known to be gone from the card, or the card is not sent', () => {
    const card = root('<div class="atlas-sb-item" data-block-id="b1">The heir of <strong>Venn</strong></div>', '<div class="atlas-sb-item" data-block-id="b2">A baker</div>');
    expect(stillShows(card, template, note)).toBe(true);
    dropHidden(card, template);
    expect(stillShows(card, template, note)).toBe(false);
    // Under a mark this version does not know, or repeated by another part.
    expect(stillShows(root('<div class="atlas-sb-item" data-id="b1">The heir of Venn</div>'), template, note)).toBe(true);
    expect(stillShows(root('<div data-block-id="b2">A baker, the heir of Venn</div>'), template, note)).toBe(true);
  });

  it('is not looked for where nothing is hidden, nor by a word another field says too', () => {
    expect(stillShows(root('<div>Anything</div>'), { ...template, players: {} }, note)).toBe(false);
    expect(stillShows(root('<div data-block-id="b2">A baker</div>'), template, { secret: 'A baker', notes: 'A baker' })).toBe(false);
  });
});
