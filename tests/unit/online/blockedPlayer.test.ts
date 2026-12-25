import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TransportError } from '../../../src/app/online/transport/types';
import { MemoryNetwork } from '../../fake/MemoryTransport';
import { memorySettings } from '../connect/memorySettings';
import { presenter } from './presentedFixtures';

const notices: string[] = [];
vi.mock('obsidian', async (importOriginal) => ({ ...(await importOriginal<object>()), Notice: class { constructor(text: string) { notices.push(text); } hide(): void {} } }));

const { OnlineSessionService } = await import('../../../src/app/online/OnlineSessionService');
const { onlineSessionStore, resetOnlineSessionStore } = await import('../../../src/app/online/onlineSessionStore');

const app = { workspace: { on: () => ({}), offref: () => {} }, vault: { getName: () => 'My Vault', getAbstractFileByPath: () => null, on: () => ({}), offref: () => {} } } as never;

afterEach(() => { resetOnlineSessionStore(); notices.length = 0; vi.restoreAllMocks(); });

async function hosting(settings: Parameters<typeof memorySettings>[0]): Promise<(error: TransportError) => void> {
  let tell: ((error: TransportError) => void) | null = null;
  const host = Object.assign(new MemoryNetwork().host('gm-id'), { onError: (cb: (error: TransportError) => void) => { tell = cb; return () => undefined; } });
  const presented = presenter();
  const service = new OnlineSessionService(app, memorySettings(settings), {
    table: async () => null, createHost: async () => host, presented, views: presented.extension.views, showRequest: () => ({ hide: () => {} }),
    playerViewSettings: { getLocalPlayerViewSettings: () => ({ showGrid: true, showTokenNameplates: false, showWidgets: true, showInitiative: true }), onChange: () => () => {} },
  });
  await service.start();
  return (error) => tell!(error);
}

describe('a player whose network blocks them', () => {
  it('is told to the GM once in a while, with what helps', async () => {
    const tell = await hosting({ playerPageUrl: 'https://page.example/' });
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    tell({ code: 'player-blocked', message: 'x' });
    tell({ code: 'player-blocked', message: 'x' });
    expect(notices).toEqual([expect.stringMatching(/phone's hotspot.*a relay/)]);
    now.mockReturnValue(62_000);
    tell({ code: 'player-blocked', message: 'x' });
    expect(notices).toHaveLength(2);
    expect(onlineSessionStore.getState().error).toBeNull();
  });

  it('is told as a matter of the own network where they are beside the GM', async () => {
    const tell = await hosting({ playerPageUrl: 'https://page.example/' });
    tell({ code: 'same-network', message: 'x' });
    expect(notices).toEqual([expect.stringContaining('on your own Wi-Fi')]);
  });

  it('is told as the relay failing where there is one', async () => {
    const tell = await hosting({ playerPageUrl: 'https://page.example/', turnServers: [{ urls: 'turn:relay.example.org', username: 'u', credential: 'c' }] });
    tell({ code: 'player-blocked', message: 'x' });
    expect(notices).toEqual([expect.stringContaining('not even through your relay')]);
    tell({ code: 'network', message: 'Lost connection to server.' });
    expect(notices).toHaveLength(1);
    expect(onlineSessionStore.getState().error).toBe('Lost connection to server.');
  });
});
