// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { HeroRow } from '../../../online-client/heroRow.mts';
import type { PlayerPortrait } from '../../../src/app/online/scene/sceneTypes';

const hero = (id: string, more: Partial<PlayerPortrait> = {}): PlayerPortrait => ({
  id, name: id.toUpperCase(), image: null, ring: '#ffffff', downed: false,
  resources: [{ share: 0.5, color: '#22c55e' } as PlayerPortrait['resources'][number]], ...more,
});

function row() {
  const list = document.createElement('ul');
  document.body.replaceChildren(list);
  const onOwn = vi.fn();
  const view = new HeroRow({ list, images: () => null, onOwn });
  view.setOwn(['anna']);
  const names = (): (string | null)[] => [...list.querySelectorAll('.hero-name')].map((name) => name.textContent);
  return { list, onOwn, view, names };
}

describe('the portraits under a picture', () => {
  it('shows each hero with name and bars, the skull when down, and makes only the own one a button for the sheet', () => {
    const { list, onOwn, view, names } = row();
    view.update([hero('anna'), hero('ben', { downed: true })]);
    expect(names()).toEqual(['ANNA', 'BEN']);
    expect([...list.children].map((item) => item.classList.contains('is-down'))).toEqual([false, true]);
    expect(list.querySelectorAll('button')).toHaveLength(1);
    list.querySelector('button')!.click();
    expect(onOwn).toHaveBeenCalledOnce();
  });

  it('keeps the keyboard on the own portrait as values change, and follows a new order', () => {
    const { list, view, names } = row();
    view.update([hero('ben'), hero('anna')]);
    const own = list.querySelector('button')!;
    own.focus();
    view.update([hero('ben', { resources: [] }), hero('anna', { downed: true })]);
    expect(document.activeElement).toBe(own);
    view.update([hero('anna'), hero('cleo'), hero('ben')]);
    expect(names()).toEqual(['ANNA', 'CLEO', 'BEN']);
    view.update([hero('ben')]);
    expect(names()).toEqual(['BEN']);
  });

  it('jolts a portrait once for each new hit, not for the hits before it was shown', () => {
    const { list, view } = row();
    const animate = vi.fn();
    view.update([hero('anna', { hits: 3 })]);
    (list.querySelector('.hero-face') as unknown as { animate: unknown }).animate = animate;
    view.update([hero('anna', { hits: 3, resources: [] })]);
    expect(animate).not.toHaveBeenCalled();
    view.update([hero('anna', { hits: 4 })]);
    expect(animate).toHaveBeenCalledOnce();
  });
});
