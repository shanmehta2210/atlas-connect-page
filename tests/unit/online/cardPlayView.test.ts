import { describe, expect, it, vi } from 'vitest';
import { CardPlayView, layTables, wireTabs, type CardNow } from '../../../online-client/cardPlay.mts';
import { pickMove } from '../../../online-client/cardRest.mts';
import type { CardPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';

const PLAY: CardPlay = {
  duality: true, proficiency: { base: 1 },
  tracks: [
    { key: 'hope', label: 'Hope', max: 6, counts: 'down', of: 'hope' }, { key: 'stress', label: 'Stress', max: 3, counts: 'up', of: 'stress' }, { key: 'proficiency', label: 'Proficiency', max: 1, counts: 'up' },
    { key: 'scars', label: 'Scars', max: 2, counts: 'up', fixed: true }, { key: 'hp', label: 'HP', max: 12, counts: 'down', of: 'hp' }, { key: 'slots', label: 'Slots', max: 4, counts: 'down' },
  ],
  bonuses: [{ name: 'Old sailor', value: 2, experience: true }, { name: 'Cook', value: 3, experience: true }],
  uses: [
    { id: 'dive', name: 'Deep Dive', cost: [{ of: 'hope', amount: 3 }], gain: [] },
    { id: 'storm', name: 'Storm', cost: [{ of: 'hope', amount: 0, any: true }], gain: [], damage: { dice: '1d6', times: 'spent', type: 'magic' } },
    { id: 'song', name: 'Tide Song', cost: [], gain: [{ of: 'stress', amount: 1 }], limit: { id: 'song', times: 1, per: 'rest' } },
    { id: 'way', name: 'Wayfarer', cost: [{ of: 'stress', amount: 1 }], gain: [], experience: 2 },
    { id: 'spear', name: 'Spear', cost: [], gain: [], damage: { dice: '1d8+1', type: 'physical' } },
  ],
};
const boxes = (key: string): string => `<span class="atlas-sb-track-value"><span class="atlas-sb-track-boxes" role="meter" aria-valuemin="0" aria-valuemax="6" aria-valuenow="0" data-connect-track="${key}"></span></span>`;

function setup(html: string, live = true, play: CardPlay = PLAY) {
  const root = document.createElement('div');
  root.innerHTML = html;
  const actions = { mark: vi.fn(), marks: vi.fn(), use: vi.fn(), again: vi.fn(), arm: vi.fn(), boost: vi.fn(), keep: vi.fn(), wear: vi.fn(), stow: vi.fn(), spend: vi.fn(), rest: { ask: vi.fn(), cancel: vi.fn() } };
  const view = new CardPlayView(root, play, live ? actions : null);
  const now: CardNow = { state: { marks: {} }, armed: new Set(), boost: false, critical: false, waiting: new Set(), changing: null };
  const show = (over: Partial<CardNow> = {}): void => view.show({ ...now, ...over });
  show();
  const named = (label: string): HTMLButtonElement => root.querySelector<HTMLButtonElement>(`[aria-label^="${label}"]`)!;
  return { root, actions, show, named, buttons: () => [...root.querySelectorAll<HTMLButtonElement>('button')], pressed: () => [...root.querySelectorAll('.atlas-sb-track-box')].map((box) => box.classList.contains('is-marked')) };
}

describe('the boxes and numbers of a card', () => {
  it('mark up to the box tapped, and the last one marked takes itself back', () => {
    const t = setup(boxes('hope'));
    expect(t.pressed()).toEqual(Array(6).fill(true));
    t.named('Hope 6').click();
    t.named('Hope 2').click();
    expect(t.actions.mark.mock.calls.map(([track, value]) => [track.key, value])).toEqual([['hope', 5], ['hope', 2]]);
    t.show({ state: { marks: { hope: 2 } } });
    expect(t.pressed()).toEqual([true, true, false, false, false, false]);
    t.named('Hope 2').click();
    expect(t.actions.mark.mock.lastCall?.[1]).toBe(1);
    expect(t.root.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Hope: 2 of 6');
  });

  it('stand before a minus and a plus that move them by one, and stop at both ends', () => {
    const t = setup(boxes('stress'));
    const [less, more] = [t.named('Stress: one less'), t.named('Stress: one more')];
    expect(less.nextElementSibling).toBe(more);
    expect(less.parentElement?.previousElementSibling).toBe(t.root.querySelector('[role="group"]'));
    expect([less.disabled, more.disabled]).toEqual([true, false]);
    more.click();
    expect(t.actions.mark).toHaveBeenLastCalledWith(PLAY.tracks[1], 1);
    t.show({ state: { marks: { stress: 2 } } });
    less.click();
    expect(t.actions.mark).toHaveBeenLastCalledWith(PLAY.tracks[1], 1);
    t.show({ state: { marks: { stress: 3 } } });
    expect([less.disabled, more.disabled]).toEqual([false, true]);
  });

  it('are one box to tick without them, and only shown where players may not change them or the card is a preview', () => {
    expect(setup(boxes('proficiency')).buttons().map((button) => button.getAttribute('aria-label'))).toEqual(['Proficiency 1']);
    const fixed = setup(boxes('scars'));
    fixed.show({ state: { marks: { scars: 1 } } });
    expect([fixed.buttons(), fixed.pressed(), fixed.root.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')]).toEqual([[], [true, false], '1']);
    const preview = setup(boxes('hope'), false);
    preview.show({ state: { marks: { hope: 1 } } });
    expect([preview.buttons(), preview.pressed().filter(Boolean).length]).toEqual([[], 1]);
  });

  it('work the same on a bar with its numbers and on numbers alone', () => {
    const bar = setup('<span class="atlas-sb-gauge" data-connect-track="hp"><span role="meter"><span class="atlas-sb-gauge-fill"></span></span><span class="atlas-sb-gauge-value">12 / 12</span></span>');
    bar.show({ state: { marks: { hp: 3 } } });
    expect(bar.root.querySelector('.atlas-sb-gauge-value')?.textContent).toBe('3 / 12');
    expect(bar.root.querySelector<HTMLElement>('.atlas-sb-gauge-fill')?.style.getPropertyValue('--atlas-sb-gauge-share')).toBe('0.25');
    bar.named('HP: one less').click();
    expect(bar.actions.mark).toHaveBeenLastCalledWith(PLAY.tracks[4], 2);
    const numbers = setup('<span class="atlas-sb-tracked" data-connect-track="slots">4<span class="atlas-sb-tracked__max"> / 4</span></span>');
    numbers.show({ state: { marks: { slots: 1 } } });
    expect(numbers.root.querySelector('.atlas-sb-tracked')?.textContent).toBe('1 / 4');
    numbers.named('Slots: one more').click();
    expect(numbers.actions.mark).toHaveBeenLastCalledWith(PLAY.tracks[5], 2);
  });
});

describe('the bonuses of a card', () => {
  it('are switched on with a tap anywhere on their line, or a key', () => {
    const line = (name: string): string => `<span data-connect-bonus="${name}"><span class="atlas-sb-arm" role="switch" tabindex="0" aria-checked="false"></span>${name}</span>`;
    const t = setup(`${line('Old sailor')}, ${line('Cook')}`);
    const [sailor, cook] = t.root.querySelectorAll<HTMLElement>('[data-connect-bonus]');
    expect(t.root.textContent).toBe('Old sailorCook');
    expect(t.root.querySelectorAll('[role="switch"]')).toHaveLength(2);
    sailor!.click();
    cook!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    expect(t.actions.arm.mock.calls.map(([bonus]) => bonus.name)).toEqual(['Old sailor', 'Cook']);
    t.show({ armed: new Set(['Cook']) });
    expect([sailor, cook].map((element) => element!.getAttribute('aria-checked'))).toEqual(['false', 'true']);
  });
});

describe('the buttons beside abilities', () => {
  it('say what they do, look spent where the hero cannot pay, and wait for the answer', () => {
    const t = setup('<span data-connect-uses="dive"></span>');
    const [dive] = t.buttons();
    expect([dive!.textContent, dive!.getAttribute('aria-label'), dive!.classList.contains('is-short')]).toEqual(['Spend 3 Hope', 'Deep Dive: Spend 3 Hope', false]);
    dive!.click();
    expect(t.actions.use).toHaveBeenLastCalledWith(PLAY.uses[0], 1);
    t.show({ state: { marks: { hope: 2 } }, waiting: new Set(['dive']) });
    expect([dive!.classList.contains('is-short'), dive!.getAttribute('aria-busy')]).toEqual([true, 'true']);
    dive!.click();
    expect(t.actions.use).toHaveBeenCalledOnce();
  });

  it('let the player pick how much to pay, no more than they have', () => {
    const t = setup('<span data-connect-uses="storm"></span>');
    t.show({ state: { marks: { hope: 2 } } });
    const storm = () => t.root.querySelector<HTMLButtonElement>('.connect-use')!;
    expect(storm().textContent).toBe('Spend a Hope · 1d6 magic damage');
    t.named('One more').click();
    expect([storm().textContent, t.named('One more').disabled, t.named('One less').disabled]).toEqual(['Spend 2 Hope · 2d6 magic damage', true, false]);
    storm().click();
    expect(t.actions.use).toHaveBeenLastCalledWith(PLAY.uses[1], 2);
    t.show({ state: { marks: { hope: 1 } } });
    expect(storm().textContent).toBe('Spend a Hope · 1d6 magic damage');
  });

  it('show a used-up one as used, and a tap takes that back', () => {
    const t = setup('<span data-connect-uses="song"></span>');
    const [song] = t.buttons();
    expect(song!.textContent).toBe('Clear a Stressonce per rest');
    t.show({ state: { marks: {}, used: { song: 1 } } });
    expect(song!.getAttribute('aria-label')).toBe('Tide Song: Used, once per rest, tap to take it back');
    song!.click();
    expect([t.actions.again.mock.calls.length, t.actions.use.mock.calls.length]).toEqual([1, 0]);
  });

  it('switch the other way to pay for Experiences, and say when damage is a critical hit', () => {
    const t = setup('<span data-connect-uses="way"></span><span data-connect-uses="spear"></span><a data-connect-use="spear">1d8+1</a>');
    const [way, spear] = t.buttons();
    way!.click();
    expect(t.actions.boost).toHaveBeenCalledOnce();
    t.show({ boost: true, critical: true });
    expect([way!.getAttribute('aria-pressed'), spear!.textContent]).toEqual(['true', '1d8+1 physical damage · critical']);
    // The dice written in the text do what the button does.
    t.root.querySelector<HTMLElement>('a')!.click();
    expect(t.actions.use).toHaveBeenLastCalledWith(PLAY.uses[4], 1);
  });

  it('are left out of a preview', () => {
    const t = setup('<p>Text<span data-connect-uses="dive song"></span></p>', false);
    expect(t.root.innerHTML).toBe('<p>Text</p>');
  });
});

describe('the numbers a hero keeps beside an ability', () => {
  const KEEPS: CardPlay = {
    ...PLAY,
    keeps: [
      { id: 'shell', name: 'Lucky Shell', as: 'number', label: 'Your number', least: 1, most: 12 }, { id: 'wave', name: 'Wave', as: 'die', label: 'Wave Die', least: 4, most: 20, start: 4 },
      { id: 'pearls', name: 'Pearls', as: 'count', label: 'Tokens', least: 0, most: 3, start: 0 }, { id: 'salt', name: 'Salt', as: 'switch', label: 'On your damage', least: 0, most: 1, start: 0, rules: { again: 2 } },
    ],
  };
  const kept = (keep: string, live = true) => setup(`<span data-connect-keep="${keep}"></span>`, live, KEEPS);

  it('are picked from all there are, which close once one is', () => {
    const t = kept('shell');
    const [open, ...choices] = t.buttons();
    const chips = () => t.root.querySelector<HTMLElement>('.connect-choices')!;
    expect([open!.textContent, chips().hidden, choices.map((choice) => choice.textContent)]).toEqual(['Pick your number', true, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']]);
    open!.click();
    expect([chips().hidden, open!.getAttribute('aria-expanded')]).toEqual([false, 'true']);
    t.named('Your number: 7').click();
    expect([t.actions.keep.mock.lastCall, chips().hidden]).toEqual([[KEEPS.keeps![0], 7], true]);
    t.show({ state: { marks: {}, kept: { shell: 7 } } });
    expect([open!.textContent, choices.filter((choice) => choice.getAttribute('aria-pressed') === 'true').map((choice) => choice.textContent)]).toEqual(['Your number: 7', ['7']]);
  });

  it('are the sizes of a die, a count or a switch', () => {
    const wave = kept('wave');
    expect(wave.buttons().map((button) => button.textContent)).toEqual(['Wave Die: d4', 'd4', 'd6', 'd8', 'd10', 'd12', 'd20']);
    const pearls = kept('pearls');
    expect([pearls.named('Tokens: one less').disabled, pearls.root.querySelector('.connect-pick-count')?.textContent]).toEqual([true, '0']);
    pearls.show({ state: { marks: {}, kept: { pearls: 2 } } });
    pearls.named('Tokens: one more').click();
    expect(pearls.actions.keep.mock.lastCall).toEqual([KEEPS.keeps![2], 3]);
    const salt = kept('salt');
    expect(salt.buttons()[0]!.textContent).toBe('On your damage: off');
    salt.buttons()[0]!.click();
    expect(salt.actions.keep.mock.lastCall).toEqual([KEEPS.keeps![3], 1]);
    salt.show({ state: { marks: {}, kept: { salt: 1 } } });
    expect([salt.buttons()[0]!.textContent, salt.buttons()[0]!.getAttribute('aria-pressed')]).toEqual(['On your damage: on', 'true']);
  });

  it('are only shown in a preview', () => {
    const t = kept('pearls', false);
    expect([t.buttons(), t.root.textContent]).toEqual([[], 'Tokens0']);
    expect(kept('shell', false).buttons()[0]!.disabled).toBe(true);
  });
});

describe('the tabs of a card', () => {
  const HTML = '<div role="tablist"><div role="tab" data-connect-tab="cards" aria-selected="true">Cards</div><div role="tab" data-connect-tab="kin">Kin</div></div><div data-connect-panel="cards">A</div><div data-connect-panel="kin" hidden>B</div>';
  it('open their panels by a tap or the arrow keys, and stay open when the card is drawn anew', () => {
    const open = new Map<string, string>();
    const draw = () => {
      const root = document.createElement('div');
      root.innerHTML = HTML;
      wireTabs(root, open);
      return { tabs: [...root.querySelectorAll<HTMLElement>('[role="tab"]')], shown: () => [...root.querySelectorAll<HTMLElement>('[data-connect-panel]')].filter((panel) => !panel.hidden).map((panel) => panel.textContent) };
    };
    const first = draw();
    expect(first.shown()).toEqual(['A']);
    first.tabs[1]!.click();
    expect([first.shown(), first.tabs.map((tab) => tab.getAttribute('aria-selected'))]).toEqual([['B'], ['false', 'true']]);
    const again = draw();
    expect(again.shown()).toEqual(['B']);
    again.tabs[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
    expect(again.shown()).toEqual(['A']);
  });
});

describe('the tables of a card on a narrow sheet', () => {
  const cell = (tag: string, row: number, column: number, text: string): string => `<${tag} data-table-row="${row}" data-table-col="${column}">${text}</${tag}>`;
  const block = (...tables: string[]): HTMLElement => {
    const root = document.createElement('div');
    root.innerHTML = `<div data-block="scores"><div class="atlas-sb-sheet-table">${tables.map((rows) => `<table>${rows}</table>`).join('')}</div></div>`;
    layTables(root);
    return root;
  };

  it('of words become a box a row, each cell under its heading, whole again where Atlas cut them in two', () => {
    const root = block(
      `<tr>${cell('th', -1, 0, 'Weapon')}${cell('th', -1, 1, 'Range')}</tr><tr>${cell('td', 0, 0, 'Harpoon')}${cell('td', 0, 1, 'Far')}</tr><tr>${cell('td', 1, 0, '')}${cell('td', 1, 1, '')}</tr>`,
      `<tr>${cell('th', -1, 2, 'Damage')}</tr><tr>${cell('td', 0, 2, '<a data-connect-roll="0">d8</a>')}</tr>`,
    );
    expect(root.querySelector('table')).toBeNull();
    expect([...root.querySelectorAll('.connect-row')].map((row) => [...row.children].map((part) => part.textContent))).toEqual([['Harpoon', 'RangeFar', 'Damaged8']]);
    expect(root.querySelector('[data-connect-roll]')).not.toBeNull();
  });

  it('have what is short side by side, and what can be done with it under it over the whole width', () => {
    const feature = 'After you make an attack with it, roll a d6: on a 1 you mark a Stress.';
    const root = block(
      `<tr>${cell('th', -1, 0, 'Weapon')}${cell('th', -1, 1, 'Range')}${cell('th', -1, 2, 'Damage')}${cell('th', -1, 3, 'Feature')}</tr>`
      + `<tr>${cell('td', 0, 0, 'Harpoon')}${cell('td', 0, 1, 'Far')}${cell('td', 0, 2, 'd8<span data-connect-uses="harpoon"></span>')}${cell('td', 0, 3, `${feature}<span data-connect-uses="feature"></span>`)}</tr>`,
    );
    const row = [...root.querySelector('.connect-row')!.children] as HTMLElement[];
    expect(row.map((part) => (part.dataset.connectUses ? `uses ${part.dataset.connectUses}` : `${part.classList.contains('is-short') ? 'short ' : ''}${part.textContent}`)))
      .toEqual(['Harpoon', 'short RangeFar', 'short Damaged8', 'uses harpoon', `Feature${feature}`]);
    // A text keeps its buttons right after its words.
    expect(row[4]!.querySelector('[data-connect-uses="feature"]')).not.toBeNull();
  });

  it('with something to press become boxes too, and the table beside them looks the same', () => {
    const armor = `<tr>${cell('th', -1, 0, 'Armor')}${cell('th', -1, 1, 'Score')}</tr><tr>${cell('td', 0, 0, 'Oilskin')}${cell('td', 0, 1, '3')}</tr>`;
    // Atlas keeps a zero-width space in an empty cell, which is left out with its heading.
    const weapon = `<tr>${cell('th', -1, 0, 'Weapon')}${cell('th', -1, 1, 'Damage')}${cell('th', -1, 2, 'Feature')}</tr>`
      + `<tr>${cell('td', 0, 0, 'Fists')}${cell('td', 0, 1, 'd8+d6<span data-connect-uses="fists"></span>')}${cell('td', 0, 2, '\u200b')}</tr>`;
    const table = (rows: string): string => `<div data-block="scores"><div class="atlas-sb-sheet-table"><table>${rows}</table></div></div>`;
    const root = document.createElement('div');
    root.innerHTML = `<section>${table(weapon)}${table(armor)}</section><section>${table(armor)}</section>`;
    layTables(root);
    const [first, second] = [...root.children];
    expect([...first!.querySelectorAll('.connect-row')].map((row) => [...row.children].map((part) => part.textContent)))
      .toEqual([['Fists', 'Damaged8+d6', ''], ['Oilskin', 'Score3']]);
    expect(first!.querySelector('table')).toBeNull();
    // Short words with nothing to press, elsewhere on the card: still a table.
    expect(second!.querySelector('table')).not.toBeNull();
  });

  it('of one column become a list under its heading, and one of numbers stays a table', () => {
    const list = block(`<tr>${cell('th', -1, 0, 'Items')}</tr><tr>${cell('td', 0, 0, 'Rope')}</tr>`);
    expect([list.querySelector('.connect-rows-heading')?.textContent, list.querySelector('.connect-list .connect-row')?.textContent]).toEqual(['Items', 'Rope']);
    expect(block(`<tr>${cell('th', -1, 0, 'STR')}${cell('th', -1, 1, 'DEX')}</tr><tr>${cell('td', 0, 0, '16 (+3)')}${cell('td', 0, 1, '12 (+1)')}</tr>`).querySelector('table')).not.toBeNull();
  });
});

describe('a rest on the card', () => {
  const RESTS: CardPlay = { ...PLAY, tier: 2, rests: true, tracks: [...PLAY.tracks, { key: 'short', label: 'Short rests left', max: 3, counts: 'down' }] };
  const card = `<div class="connect-tracks">${boxes('stress')}</div>`;
  const button = (t: ReturnType<typeof setup>, text: string): HTMLButtonElement => t.buttons().find((candidate) => candidate.textContent?.startsWith(text))!;
  const moves = (t: ReturnType<typeof setup>): string[] => t.buttons().filter((one) => one.className === 'connect-move' && !one.hidden).map((one) => one.textContent ?? '');

  it('is asked of the GM with two moves, each saying what it does to this hero', () => {
    const t = setup(card, true, RESTS);
    t.show({ state: { marks: { stress: 2, hp: 9, short: 2 } } });
    button(t, 'Rest').click();
    expect(moves(t)).toEqual(['Tend to WoundsClears 1d4+2 Hit Points (3 marked), yours or an ally\u2019s', 'Clear StressClears 1d4+2 Stress (2 marked)', 'Repair ArmorNot counted on this sheet', 'PrepareA Hope, or 2 together with others']);
    expect(button(t, 'Short rest').textContent).toBe('Short rest (2 left)');
    expect(button(t, 'Ask your GM').disabled).toBe(true);
    button(t, 'Clear Stress').click();
    button(t, 'Clear Stress').click();
    expect(button(t, 'Clear Stress').textContent).toContain('\u00d72');
    button(t, 'Ask your GM').click();
    expect(t.actions.rest.ask).toHaveBeenCalledWith('short', ['stress', 'stress']);
  });

  it('is a long one where no short one is left, with a project, and can be taken back until the GM answers', () => {
    const t = setup(card, true, RESTS);
    t.show({ state: { marks: { short: 0 } } });
    button(t, 'Rest').click();
    expect(button(t, 'Short rest').disabled).toBe(true);
    expect(moves(t).map((text) => text.split('Clears')[0])).toContain('Work on a ProjectTell your GM what you work on');
    t.show({ state: { marks: {}, rest: { rest: 'long', moves: ['prepare', 'project'] } } });
    expect(t.root.querySelector('.connect-rest [role="status"]')?.textContent).toBe('Asked your GM for a long rest: Prepare, Work on a Project.');
    button(t, 'Take back').click();
    expect(t.actions.rest.cancel).toHaveBeenCalled();
    t.show({ state: { marks: {}, rest: { rest: 'long', moves: ['prepare', 'project'], granted: true } } });
    expect(button(t, 'End the rest')).toBeDefined();
  });

  it('is not offered on a card only looked at, nor by a GM\u2019s Connect without rests', () => {
    expect(setup(card, false, RESTS).root.querySelector('.connect-rest')).toBeNull();
    expect(setup(card).root.querySelector('.connect-rest')).toBeNull();
  });

  it('takes a move once, twice and not at all, and a third in place of the first', () => {
    expect(pickMove(['wounds'], 'wounds')).toEqual(['wounds', 'wounds']);
    expect(pickMove(['wounds', 'wounds'], 'wounds')).toEqual([]);
    expect(pickMove(['wounds', 'stress'], 'armor')).toEqual(['stress', 'armor']);
    expect(pickMove(['wounds', 'stress'], 'stress')).toEqual(['wounds']);
  });
});
