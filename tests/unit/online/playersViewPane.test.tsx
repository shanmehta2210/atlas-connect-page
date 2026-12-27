import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayersView } from '../../../src/app/online/players-view/PlayersView';
import type { PlayersViewEnv } from '../../../src/app/online/players-view/playersViewEnv';
import { onlineSessionStore, resetOnlineSessionStore } from '../../../src/app/online/onlineSessionStore';
import type { SessionPlayer } from '../../../src/app/online/GmSession';
import { Handouts } from '../../../src/app/online/handouts';
import { PERSON_LABEL, PERSON_TELL_LABEL, PERSON_OUT_LABEL, TITLE_CARD_LABEL, STOP_TITLE_CARD_LABEL } from '../../../src/app/online/ui/onlineCopy';
import { Stage } from '../../../src/app/online/stage';

const ADA: SessionPlayer = { playerId: 'a', name: 'Ada', status: 'admitted' };
const BOB: SessionPlayer = { playerId: 'b', name: 'Bob', status: 'pending' };

function pane() {
  let down = false;
  let shown: { viewId: string; tabId: string } | null = { viewId: 'v', tabId: 'mill' };
  const curtainHears = new Set<() => void>();
  const handouts = new Handouts();
  const stage = new Stage();
  const service = { start: vi.fn(() => Promise.resolve()), stop: vi.fn(), allow: vi.fn(), deny: vi.fn(), watch: vi.fn(() => true), lines: vi.fn(() => ({ a: { way: 'second' as const, delay: 90 } })), hasPrivateRoll: vi.fn(() => false), showRoll: vi.fn(() => true), hearsMusic: vi.fn(() => true) };
  let music = true;
  const musicHears = new Set<() => void>();
  const present = vi.fn(() => { shown = { viewId: 'v', tabId: 'cave' }; return Promise.resolve(); });
  const view = { viewId: 'v', kind: 'map', activeTabId: 'mill', tabs: [{ tabId: 'mill', name: 'Old mill' }, { tabId: 'cave', name: 'Cave' }] };
  const env = {
    service, handouts, pageUrl: () => 'https://page.example.org/', pickHandout: vi.fn(), stage, pickPicture: vi.fn(), pickPerson: vi.fn(), writeTitleCard: vi.fn(),
    music: { on: () => music, set: (to: boolean) => { music = to; for (const hear of musicHears) hear(); }, subscribe: (hear: () => void) => { musicHears.add(hear); return () => musicHears.delete(hear); } },
    presentation: { current: () => shown, present, subscribe: () => () => undefined },
    views: { active: () => null, list: () => [view], subscribe: () => () => undefined },
    summaries: { read: () => NOTHING, subscribe: () => () => undefined },
    curtain: { get ownDown() { return down; }, down: () => down, setOwn: (to: boolean) => { down = to; for (const hear of curtainHears) hear(); }, subscribe: (hear: () => void) => { curtainHears.add(hear); return () => curtainHears.delete(hear); } },
  } as unknown as PlayersViewEnv;
  const host = document.body.createDiv();
  const root = createRoot(host);
  const show = (moves = 0, given: PlayersViewEnv | null = env): void => { act(() => root.render(<PlayersView env={given} moves={moves} />)); };
  const button = (name: string): HTMLButtonElement | undefined => [...host.querySelectorAll('button')].find((each) => (each.getAttribute('aria-label') ?? each.textContent ?? '').startsWith(name));
  const press = (name: string): void => { act(() => button(name)!.click()); };
  return { host, show, button, press, service, view, present, env, handouts, stage, close: () => act(() => root.unmount()) };
}
const NOTHING = { tabId: null, name: null, characters: [] };
const hosting = (players: SessionPlayer[]): void => { act(() => onlineSessionStore.setState({ status: 'hosting', peerId: 'host', joinUrl: 'https://page.example.org/#join', players })); };

describe("the players' view pane", () => {
  beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; vi.useFakeTimers(); });
  afterEach(() => { act(() => resetOnlineSessionStore()); vi.useRealTimers(); document.body.empty(); });

  it('waits for Atlas, then offers to start a session', () => {
    const { host, show, press, service } = pane();
    show(0, null);
    expect(host.textContent).toContain('not running yet');
    show();
    expect(host.querySelector('iframe')).toBeNull();
    press('Start online session');
    expect(service.start).toHaveBeenCalledOnce();
  });

  it("keeps Atlas's music from players and gives it back, and says who hears it", () => {
    const { host, show, press, button, env } = pane();
    show();
    hosting([ADA]);
    press('How your players');
    expect(host.textContent).toContain('second way in, 90 ms, hears the music');
    expect(button("Keep Atlas's music")!.classList.contains('is-active')).toBe(false);
    press("Keep Atlas's music");
    expect(env.music.on()).toBe(false);
    expect(button("Let players hear")!.classList.contains('is-active')).toBe(true);
    press("Let players hear");
    expect(env.music.on()).toBe(true);
  });

  it('shows the page while hosting, and lets in who is waiting', () => {
    const { host, show, press, service, close } = pane();
    show();
    hosting([ADA, BOB]);
    expect(host.querySelectorAll('iframe')).toHaveLength(1);
    expect(host.textContent).toContain('1 player');
    expect(host.textContent).toContain('Bob wants to join');
    press('Allow');
    expect(service.allow).toHaveBeenCalledWith('b');
    // Someone waiting is nobody to look as yet.
    expect([...host.querySelectorAll('option')].map((each) => each.textContent)).toEqual(['As any player', 'As Ada']);
    press('How your players are connected');
    expect(host.textContent).toContain('second way in, 90 ms');
    close();
  });

  it('keeps whom it looks as when it moves to another window, and lets go of a player who was removed', () => {
    const { host, show } = pane();
    show();
    hosting([ADA]);
    const select = host.querySelector('select')!;
    act(() => { select.value = 'a'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    const before = host.querySelector('iframe');
    show(1);
    expect(host.querySelector('iframe')).not.toBe(before);
    expect(host.querySelector('select')!.value).toBe('a');
    hosting([]);
    expect(host.querySelector('select')!.value).toBe('');
  });

  it("offers the GM's map only while players see another one", () => {
    const { show, button, press, view, present } = pane();
    show();
    hosting([ADA]);
    expect(button('Show players the map you have open')).toBeUndefined();
    view.activeTabId = 'cave';
    act(() => { vi.advanceTimersByTime(3_000); });
    expect(button('Show players the map you have open: Cave')).toBeDefined();
    press('Show players the map you have open');
    expect(present).toHaveBeenCalledWith('v');
    act(() => { vi.advanceTimersByTime(3_000); });
    expect(button('Show players the map you have open')).toBeUndefined();
  });

  it('hides the map, shows and takes back an image, and asks before it stops with players in', () => {
    const { show, button, press, env, handouts, stage, service } = pane();
    show();
    hosting([ADA]);
    press('Hide the map from players');
    expect(env.curtain.down()).toBe(true);
    press('Show the map to players again');
    expect(env.curtain.down()).toBe(false);
    press('Show image to players');
    expect(env.pickHandout).toHaveBeenCalledOnce();
    act(() => handouts.show({ path: 'a.png', title: 'A' }));
    press('Stop showing image to players');
    expect(handouts.current()).toBeNull();
    press('Show a scene picture');
    expect(env.pickPicture).toHaveBeenCalledOnce();
    act(() => stage.showPicture({ path: 'b.png', title: '' }));
    press(PERSON_LABEL);
    expect(env.pickPerson).toHaveBeenCalledTimes(1);
    // Whoever stands there is listed, their name told or hidden, and out again.
    act(() => stage.addPerson({ path: 'c.png', name: 'Orla', ring: null, known: false }));
    press(`${PERSON_TELL_LABEL}: Orla`);
    expect(stage.people()[0]!.known).toBe(true);
    press(`${PERSON_OUT_LABEL}: Orla`);
    expect(stage.people()).toEqual([]);
    press(TITLE_CARD_LABEL);
    expect(env.writeTitleCard).toHaveBeenCalledTimes(1);
    act(() => { stage.showCards('Now.', true); });
    press(STOP_TITLE_CARD_LABEL);
    expect(stage.cards()).toBeNull();
    press('Take the scene picture away');
    expect(stage.picture()).toBeNull();
    expect(button('Show my last roll to players')!.disabled).toBe(true);
    press('Stop online session');
    expect(service.stop).not.toHaveBeenCalled();
    hosting([]);
    press('Stop online session');
    expect(service.stop).toHaveBeenCalledOnce();
  });
});
