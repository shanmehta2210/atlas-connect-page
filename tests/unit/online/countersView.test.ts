import { beforeEach, describe, expect, it } from 'vitest';
import { CountersView } from '../../../online-client/countersView.mts';
import type { PlayerWidget } from '../../../src/app/online/scene/sceneTypes';

const widget = (id: string, fields: Partial<PlayerWidget>): PlayerWidget => ({ id, type: 'counter', label: id, icon: 'flame', value: 0, ...fields });
const fear = (value: number): PlayerWidget => widget('f', { label: 'Fear', icon: 'terror', value, color: '#ffffff' });

let host: HTMLElement;
let view: CountersView;
const lit = (): number => host.querySelectorAll('.fear-token.is-lit').length;
const lines = (): string[] => [...host.querySelectorAll('.counter')].map((each) => `${each.querySelector('.counter-name')!.textContent} ${each.querySelector('.counter-count')!.textContent}`);

beforeEach(() => {
  host = document.createElement('div');
  view = new CountersView(host);
});

describe('the GM\'s counters at the top of the page', () => {
  it('shows Fear as twelve tokens, lit as far as it goes, first of all', () => {
    view.show([widget('Torches', { value: 3 }), fear(5)]);
    expect(host.firstElementChild!.className).toContain('fear');
    expect(host.querySelectorAll('.fear-token')).toHaveLength(12);
    expect([lit(), host.querySelector('.fear-count')!.textContent, host.querySelector('.fear-name')!.textContent]).toEqual([5, '5', 'Fear']);
    expect(lines()).toEqual(['Torches 3']);
  });

  it('lights and darkens the same tokens as Fear comes and goes, and says what goes beyond them', () => {
    view.show([fear(2)]);
    const row = host.querySelector('.fear')!;
    view.show([fear(8)]);
    expect([lit(), host.querySelector('.fear')]).toEqual([8, row]);
    expect(row.className).toContain('is-high');
    view.show([fear(1)]);
    expect([lit(), row.className]).toEqual([1, 'fear']);
    view.show([fear(14)]);
    expect([lit(), host.querySelector('.fear-count')!.textContent]).toEqual([12, '14']);
    expect(row.className).toContain('is-full');
  });

  it('draws a clock by its wedges, a counter with an end by a ring and a timer by its time', () => {
    view.show([
      widget('Ritual', { type: 'clock', value: 2, most: 6 }), widget('Smell', { value: 3, most: 4, color: '#4dff58' }), widget('Torch', { type: 'timer', value: 125, most: 250 }), widget('Gold', { value: 40 }),
    ]);
    expect(lines()).toEqual(['Ritual 2 / 6', 'Smell 3 / 4', 'Torch 02:05', 'Gold 40']);
    const [ritual, smell, torch, gold] = [...host.querySelectorAll<HTMLElement>('.counter')];
    expect([ritual!.querySelectorAll('.counter-wedge').length, ritual!.querySelectorAll('.is-filled').length]).toEqual([6, 2]);
    expect(smell!.querySelector('.counter-ring')!.getAttribute('stroke-dasharray')).toBe('75.00 100');
    expect(smell!.style.getPropertyValue('--counter-color')).toBe('#4dff58');
    expect(torch!.querySelector('.counter-ring')!.getAttribute('stroke-dasharray')).toBe('50.00 100');
    expect(gold!.querySelector('.counter-ring')).toBeNull();
  });

  it('keeps an element while only its count changes, and follows the GM\'s order, names and removals', () => {
    view.show([widget('a', { value: 1 }), widget('b', { value: 1 })]);
    const [a, b] = [...host.querySelectorAll('.counter')];
    view.show([widget('b', { value: 2 }), widget('a', { value: 1 })]);
    expect([...host.querySelectorAll('.counter')]).toEqual([b, a]);
    view.show([widget('a', { value: 1, label: 'Doom' })]);
    expect(lines()).toEqual(['Doom 1']);
    view.show([]);
    expect(host.hidden).toBe(true);
  });

  it('draws an unknown icon as a skull, and a second Fear or one with a long row of its own as a dial', () => {
    view.show([fear(3), { ...fear(4), id: 'g' }, widget('x', { icon: 'no such icon' })]);
    expect(lines()).toEqual(['Fear 4 / 12', 'x 0']);
    view.show([{ ...fear(4), most: 40 }]);
    expect([host.querySelector('.fear'), lines()]).toEqual([null, ['Fear 4 / 40']]);
  });
});
