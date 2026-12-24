import { describe, expect, it } from 'vitest';
import { countText, isFearCounter, mostOf, nameOf } from '../../../src/app/online/page/counters';
import type { PlayerWidget } from '../../../src/app/online/scene/sceneTypes';

const widget = (fields: Partial<PlayerWidget>): PlayerWidget => ({ id: 'a', type: 'counter', label: 'Torches', icon: 'flame', value: 3, ...fields });

describe('the GM\'s counters as players read them', () => {
  it('says how many, out of how many where it has an end, and a timer\'s time', () => {
    expect(countText(widget({}))).toBe('3');
    expect(countText(widget({ most: 6 }))).toBe('3 / 6');
    expect(countText(widget({ type: 'clock', most: 4, value: 1 }))).toBe('1 / 4');
    expect(countText(widget({ type: 'timer', most: 300, value: 125 }))).toBe('02:05');
  });

  it('takes a counter called Fear as Daggerheart\'s, twelve at most', () => {
    expect(isFearCounter({ type: 'counter', label: ' fear ' })).toBe(true);
    expect(isFearCounter({ type: 'clock', label: 'Fear' })).toBe(false);
    expect(mostOf(widget({ label: 'Fear' }))).toBe(12);
    expect(mostOf(widget({ label: 'Fear', most: 6 }))).toBe(6);
    expect(mostOf(widget({}))).toBeUndefined();
  });

  it('names one without a label by its kind', () => {
    expect([nameOf(widget({ label: ' ' })), nameOf(widget({ label: '', type: 'clock' })), nameOf(widget({ label: '', type: 'timer' }))])
      .toEqual(['Counter', 'Clock', 'Timer']);
  });
});
