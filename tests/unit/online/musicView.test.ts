import { afterEach, describe, expect, it, vi } from 'vitest';
import { MusicView } from '../../../online-client/musicView.mts';

const settle = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

async function page(volume = 60, plays = true) {
  const [button, panel] = [document.createElement('button'), document.createElement('div')];
  button.hidden = true;
  panel.hidden = true;
  document.body.append(button, panel);
  const player = { held: false, receive: vi.fn(), wake: vi.fn(), setVolume: vi.fn(), end: vi.fn() };
  let changed = (): void => undefined;
  const [ask, onVolume] = [vi.fn(), vi.fn()];
  const view = new MusicView({ button, panel, volume, onVolume, ask, player: (_volume, onState) => { changed = onState; return player; }, plays: () => Promise.resolve(plays) });
  await settle();
  const [mute, slider] = [panel.querySelector('button')!, panel.querySelector('input')!];
  const slide = (to: number): void => { slider.value = String(to); slider.dispatchEvent(new Event('input')); };
  return { button, panel, player, view, ask, onVolume, mute, slider, slide, hold: (held: boolean) => { player.held = held; changed(); }, note: () => panel.querySelector('p')!.textContent };
}

describe("the page's music button", () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('comes with the first music and stays, for the next', async () => {
    const w = await page();
    expect(w.ask).toHaveBeenCalledExactlyOnceWith(true);
    expect(w.button.hidden).toBe(true);
    w.view.receive('early');
    w.view.playing(true);
    expect(w.button.hidden).toBe(false);
    w.view.receive('music');
    w.view.playing(false);
    w.view.receive('late');
    expect(w.player.receive.mock.calls).toEqual([['music']]);
    expect(w.button.hidden).toBe(false);
    expect(w.player.end).toHaveBeenCalledOnce();
    w.view.close();
    expect(w.button.hidden).toBe(true);
  });

  it('sets how loud, and at nothing asks the GM for none', async () => {
    const w = await page();
    w.slide(30);
    expect([w.player.setVolume.mock.lastCall, w.onVolume.mock.lastCall]).toEqual([[30], [30]]);
    // The bar is filled as far as it is loud, to its very end.
    const filled = (): string => w.slider.style.getPropertyValue('--fill');
    expect(filled()).toBe('0.3');
    w.slide(100);
    expect(filled()).toBe('1');
    w.slide(30);
    expect(w.ask).toHaveBeenCalledOnce();
    w.mute.click();
    expect([w.ask.mock.lastCall, w.onVolume.mock.lastCall, w.slider.value]).toEqual([[false], [0], '0']);
    expect(w.mute.getAttribute('aria-label')).toBe('Turn the music on');
    w.mute.click();
    expect([w.ask.mock.lastCall, w.slider.value]).toEqual([[true], '30']);
  });

  it('asks for nothing while it was left off last time', async () => {
    const w = await page(0);
    expect(w.ask).not.toHaveBeenCalled();
    w.mute.click();
    expect([w.ask.mock.lastCall, w.slider.value]).toEqual([[true], '60']);
  });

  it('says so while the browser holds its sound back, and lets it go at any tap', async () => {
    const w = await page();
    w.view.playing(true);
    w.hold(true);
    expect(w.button.classList.contains('has-offer')).toBe(true);
    expect(w.note()).toContain('Tap anywhere');
    document.body.dispatchEvent(new Event('pointerup', { bubbles: true }));
    expect(w.player.wake).toHaveBeenCalled();
    w.hold(false);
    expect([w.button.classList.contains('has-offer'), w.note()]).toEqual([false, '']);
  });

  it('says so in a browser that cannot, and asks for none', async () => {
    const w = await page(60, false);
    w.view.playing(true);
    expect(w.ask).not.toHaveBeenCalled();
    expect([w.slider.disabled, w.mute.disabled]).toEqual([true, true]);
    expect(w.note()).toContain('cannot play');
  });

  it('opens and closes as the menus do', async () => {
    const w = await page();
    w.button.click();
    expect([w.panel.hidden, w.button.getAttribute('aria-expanded')]).toEqual([false, 'true']);
    w.slider.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(w.panel.hidden).toBe(false);
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(w.panel.hidden).toBe(true);
    w.button.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(w.panel.hidden).toBe(true);
  });
});
