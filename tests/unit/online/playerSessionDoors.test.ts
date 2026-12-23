import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DoorRefused } from '../../../src/app/online/tools/doors';
import type { PeerLink } from '../../../src/app/online/transport/types';
import { controlWorld } from './controlFixtures';

describe('PlayerSession doors', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('asks for a door of the scene it has, and tells of a refusal with its reason', async () => {
    const w = controlWorld();
    const refused: DoorRefused[] = [];
    const a = await w.join('A', { onDoorRefused: (door) => refused.push(door) });
    // No scene yet: nothing to ask of.
    expect(a.session.sendDoor('wall-1', true)).toBe(false);
    w.present();
    const { link } = a.session as unknown as { link: PeerLink };
    const send = vi.spyOn(link, 'send');
    expect(a.session.sendDoor('wall-1', true)).toBe(true);
    const sent = JSON.parse(String(send.mock.calls.at(-1)![1])) as { sceneId: string };
    expect(sent).toEqual({ v: 1, type: 'map-door', sceneId: expect.any(String), doorId: 'wall-1', open: true });
    w.gm.send(a.playerId, { v: 1, type: 'door-refused', sceneId: sent.sceneId, doorId: 'wall-1', reason: 'locked' });
    w.gm.send(a.playerId, { v: 1, type: 'door-refused', sceneId: sent.sceneId, doorId: 'wall-1' });
    expect(refused).toEqual([{ sceneId: sent.sceneId, doorId: 'wall-1', reason: 'locked' }, { sceneId: sent.sceneId, doorId: 'wall-1' }]);
    link.close();
    expect(a.session.sendDoor('wall-1', false)).toBe(false);
    w.finish();
  });
});
