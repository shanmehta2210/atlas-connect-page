import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SheetRefused, SheetStateChange } from '../../../packages/atlas-host/src/sheets/sheets';
import type { PeerLink } from '../../../src/app/online/transport/types';
import { controlWorld } from './controlFixtures';

describe('PlayerSession sheets', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("numbers what the player does on their sheet, and hands on the GM's answers", async () => {
    const w = controlWorld();
    const states: SheetStateChange[] = [];
    const refused: SheetRefused[] = [];
    const a = await w.join('A', { onSheetState: (change) => states.push(change), onSheetRefused: (refusal) => refused.push(refusal) });
    const { link } = a.session as unknown as { link: PeerLink };
    const send = vi.spyOn(link, 'send');
    expect([a.session.sendSheetPlay('hero', { kind: 'mark', values: { hope: 3 } }), a.session.sendSheetPlay('hero', { kind: 'use', use: 'dive' })]).toEqual([1, 2]);
    expect(send.mock.calls.map(([, text]) => JSON.parse(String(text)) as unknown)).toEqual([
      { v: 1, type: 'sheet-play', tokenId: 'hero', play: { kind: 'mark', values: { hope: 3 } }, seq: 1 }, { v: 1, type: 'sheet-play', tokenId: 'hero', play: { kind: 'use', use: 'dive' }, seq: 2 },
    ]);
    w.gm.send(a.playerId, { v: 1, type: 'sheet-state', tokenId: 'hero', resources: [], state: { marks: { hope: 3 } }, seq: 1 });
    w.gm.send(a.playerId, { v: 1, type: 'sheet-state', tokenId: 'hero', resources: [], state: { marks: { hope: 2 } } });
    w.gm.send(a.playerId, { v: 1, type: 'sheet-refused', tokenId: 'hero', refusal: { reason: 'used' }, seq: 2 });
    expect(states).toEqual([{ tokenId: 'hero', resources: [], state: { marks: { hope: 3 } }, seq: 1 }, { tokenId: 'hero', resources: [], state: { marks: { hope: 2 } } }]);
    expect(refused).toEqual([{ tokenId: 'hero', refusal: { reason: 'used' }, seq: 2 }]);
    link.close();
    expect(a.session.sendSheetPlay('hero', { kind: 'use', use: 'dive' })).toBeNull();
    w.finish();
  });
});
