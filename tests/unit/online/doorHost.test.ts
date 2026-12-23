import { describe, expect, it, vi } from 'vitest';
import type { SessionHandler, SessionPlayer } from '../../../src/app/online/GmSession';
import { decodeControl, encodeControl, PLAYER_MESSAGE_TYPES, type ControlMessage } from '../../../src/app/online/protocol';
import { DoorHost } from '../../../src/app/online/tools/DoorHost';
import { distanceToLine, DOORS_PER_SECOND } from '../../../src/app/online/tools/doors';
import type { StockDoors } from '../../../src/connect/stockDoors';
import { playerScene, playerToken } from './sceneFixtures';

const ANA: SessionPlayer = { playerId: 'p1', name: 'Ana', status: 'admitted' };
const BEN: SessionPlayer = { playerId: 'p2', name: 'Ben', status: 'admitted' };

function world(options: { doors?: null; cutscene?: () => boolean } = {}) {
  const sent: Array<[string, ControlMessage]> = [];
  const turned: unknown[][] = [];
  let handler: SessionHandler | null = null;
  let now = 0;
  let held = true;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  // The door stands at x = 300 on a 70-pixel grid; Ana's hero is a cell away, her owl across the map.
  const walls: Record<string, Record<string, unknown>> = {
    d: { id: 'd', type: 'door', p1: { x: 300, y: 365 }, p2: { x: 300, y: 435 } },
    lock: { id: 'lock', type: 'door', locked: true, p1: { x: 300, y: 295 }, p2: { x: 300, y: 365 } },
    unseen: { id: 'unseen', type: 'door', p1: { x: 230, y: 435 }, p2: { x: 230, y: 365 } },
  };
  const scene = playerScene({
    tokens: { hero: playerToken({ x: 230, y: 400 }), owl: playerToken({ x: 900, y: 700 }), ally: playerToken({ x: 900, y: 100 }) },
    doors: [{ id: 'd', x: 300, y: 400, open: false }, { id: 'lock', x: 300, y: 330, open: false }],
  });
  const slot = { sceneId: scene.sceneId, lastSent: scene, tab: { viewId: 'v1' }, mapPath: 'maps/inn.atlasmap' };
  const doors: StockDoors = {
    set: (...args) => {
      turned.push(args);
      if (walls[args[2]]!.locked) return 'locked';
      walls[args[2]]!.closed = !args[3];
      return 'done';
    },
  };
  const host = new DoorHost({
    session: { use: (h: SessionHandler) => { handler = h; return () => { handler = null; }; }, send: (id: string, m: ControlMessage) => { sent.push([id, m]); } } as never,
    projection: { slotOf: () => slot, shownSnapshot: () => (held ? { objects: { walls } } : null) } as never,
    control: { controls: (playerId, tokenId) => (playerId === 'p1' ? tokenId !== 'ally' : tokenId === 'ally') },
    doors: options.doors === null ? null : doors,
    ...(options.cutscene ? { cutscene: { running: options.cutscene } } : {}),
  });
  host.start();
  const ask = (player: SessionPlayer, doorId: string, open: boolean, sceneId = scene.sceneId): ControlMessage | null => {
    const before = sent.length;
    handler?.onMessage?.(player, { v: 1, type: 'map-door', sceneId, doorId, open });
    return sent.length > before ? sent.at(-1)![1] : null;
  };
  const refusal = (doorId: string, reason?: string) => ({ v: 1, type: 'door-refused', sceneId: scene.sceneId, doorId, ...(reason ? { reason } : {}) });
  return { host, scene, walls, turned, ask, refusal, hold: (on: boolean) => { held = on; }, tick: (ms: number) => { now += ms; } };
}

describe('doors players open', () => {
  it("turn in the GM's Atlas when one of the player's tokens stands by them, and shut again", () => {
    const w = world();
    expect(w.ask(ANA, 'd', true)).toBeNull();
    expect(w.walls.d!.closed).toBe(false);
    expect(w.ask(ANA, 'd', false)).toBeNull();
    expect(w.walls.d!.closed).toBe(true);
    expect(w.turned).toEqual([['v1', 'maps/inn.atlasmap', 'd', true], ['v1', 'maps/inn.atlasmap', 'd', false]]);
  });

  it('a second tap before the first is answered does not turn the door back', () => {
    const w = world();
    w.ask(ANA, 'd', true);
    expect(w.ask(ANA, 'd', true)).toBeNull();
    expect(w.turned).toHaveLength(1);
    expect(w.walls.d!.closed).toBe(false);
  });

  it('stay as they are for a player whose tokens are all too far off, who is not told what is locked', () => {
    const w = world();
    expect(w.ask(BEN, 'd', true)).toEqual(w.refusal('d', 'far'));
    expect(w.ask(BEN, 'lock', true)).toEqual(w.refusal('lock', 'far'));
    expect(w.turned).toEqual([]);
    expect(w.ask(ANA, 'lock', true)).toEqual(w.refusal('lock', 'locked'));
  });

  it("are only those the player was sent, on the scene they have and the GM's Atlas holds", () => {
    const w = world();
    expect(w.ask(ANA, 'unseen', true)).toEqual(w.refusal('unseen'));
    expect(w.ask(ANA, 'nowhere', true)).toEqual(w.refusal('nowhere'));
    expect(w.ask(ANA, 'd', true, 'other')).toEqual({ ...w.refusal('d'), sceneId: 'other' });
    w.hold(false);
    expect(w.ask(ANA, 'd', true)).toEqual(w.refusal('d', 'not-held'));
    expect(w.turned).toEqual([]);
  });

  it('stay as they are during a cutscene and on an Atlas whose doors Connect cannot reach', () => {
    const playing = world({ cutscene: () => true });
    expect(playing.ask(ANA, 'd', true)).toEqual(playing.refusal('d'));
    const none = world({ doors: null });
    expect(none.ask(ANA, 'd', true)).toEqual(none.refusal('d'));
  });

  it('takes a few requests a second from each player, and hears none once stopped', () => {
    const w = world();
    for (let index = 0; index < DOORS_PER_SECOND + 3; index++) w.ask(ANA, 'd', index % 2 === 0);
    expect(w.turned).toHaveLength(DOORS_PER_SECOND);
    w.tick(1001);
    w.ask(ANA, 'd', false);
    expect(w.turned).toHaveLength(DOORS_PER_SECOND + 1);
    w.host.stop();
    w.tick(1001);
    w.ask(ANA, 'd', true);
    expect(w.turned).toHaveLength(DOORS_PER_SECOND + 1);
  });

  it('measures the distance to the whole door, not to its middle', () => {
    expect(distanceToLine({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distanceToLine({ x: 13, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
    expect(distanceToLine({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 })).toBe(5);
  });

  it('travel as map-door, which a player may send, and door-refused, which only the GM sends', () => {
    expect(PLAYER_MESSAGE_TYPES.has('map-door')).toBe(true);
    expect(PLAYER_MESSAGE_TYPES.has('door-refused')).toBe(false);
    const request: ControlMessage = { v: 1, type: 'map-door', sceneId: 's', doorId: 'd', open: true };
    expect(decodeControl(encodeControl(request))).toEqual({ kind: 'message', message: request });
    expect(decodeControl(JSON.stringify({ ...request, open: 'yes' })).kind).toBe('invalid');
    // A reason of a newer GM is dropped, not the refusal.
    expect(decodeControl(JSON.stringify({ v: 1, type: 'door-refused', sceneId: 's', doorId: 'd', reason: 'stuck' }))).toEqual({
      kind: 'message', message: { v: 1, type: 'door-refused', sceneId: 's', doorId: 'd' },
    });
  });
});
