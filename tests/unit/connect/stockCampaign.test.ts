import { describe, expect, it, vi } from 'vitest';
import { campaignsIn, campaignSwitch, isCampaignFile, playCampaignWhileHosting, type Campaign } from '../../../src/connect/stockCampaign';

const settle = async (): Promise<void> => { for (let i = 0; i < 4; i += 1) await Promise.resolve(); };

function table(campaigns: Campaign[], chosen = 'auto', playing: string | null = null) {
  let status = 'idle';
  const listeners = new Set<() => void>();
  const changes = new Set<() => void>();
  const state = { playing, chosen, campaigns };
  const said: string[] = [];
  const atlas = { playing: () => state.playing, play: vi.fn((id: string) => { state.playing = id; }), stop: vi.fn(() => { state.playing = null; }) };
  const end = playCampaignWhileHosting({
    campaign: () => atlas, campaigns: () => Promise.resolve(state.campaigns), chosen: () => state.chosen,
    onChange: (listener) => { changes.add(listener); return () => changes.delete(listener); },
    hosting: { state: () => ({ status }), subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; } },
    notify: (name) => { said.push(name); },
  });
  return {
    atlas, state, said, end,
    host: async (now: string) => { status = now; for (const listener of [...listeners]) listener(); await settle(); },
    change: async () => { for (const listener of [...changes]) listener(); await settle(); },
    listening: () => listeners.size + changes.size,
  };
}
const SEA: Campaign = { id: 'sea', name: 'Sea', lastPlayed: 20 };
const SAND: Campaign = { id: 'sand', name: 'Sand', lastPlayed: 10 };

describe("Atlas's campaign while Connect hosts", () => {
  it('is the one played last, from the start of a session to its end', async () => {
    const t = table([SEA, SAND]);
    expect(t.atlas.play).not.toHaveBeenCalled();
    await t.host('hosting');
    await t.host('hosting');
    expect([t.state.playing, t.atlas.play.mock.calls, t.said]).toEqual(['sea', [['sea']], ['Sea']]);
    await t.host('idle');
    expect(t.state.playing).toBeNull();
  });

  it('is the chosen one, follows a new choice at once, and none where that is the choice', async () => {
    const t = table([SEA, SAND], 'sand');
    await t.host('hosting');
    expect(t.state.playing).toBe('sand');
    t.state.chosen = 'sea';
    await t.change();
    expect(t.state.playing).toBe('sea');
    t.state.chosen = 'off';
    await t.change();
    expect(t.state.playing).toBeNull();
    const none = table([SEA], 'off');
    await none.host('hosting');
    expect(none.atlas.play).not.toHaveBeenCalled();
  });

  it('is played as soon as it is made during a session, and stays although another is made', async () => {
    const t = table([]);
    await t.host('hosting');
    expect(t.state.playing).toBeNull();
    t.state.campaigns = [SAND];
    await t.change();
    expect(t.state.playing).toBe('sand');
    t.state.campaigns = [SEA, SAND];
    await t.change();
    expect([t.state.playing, t.said]).toEqual(['sand', ['Sand']]);
  });

  it("is left alone where a table of Atlas's own plays another", async () => {
    const t = table([SEA], 'auto', 'theirs');
    await t.host('hosting');
    await t.host('idle');
    expect([t.state.playing, t.atlas.play.mock.calls.length, t.atlas.stop.mock.calls.length]).toEqual(['theirs', 0, 0]);
  });

  it('left on when Obsidian was closed is taken up again, and ends with the session', async () => {
    const t = table([SEA], 'auto', 'sea');
    await t.host('hosting');
    expect([t.atlas.play.mock.calls.length, t.said]).toEqual([0, ['Sea']]);
    t.end();
    expect([t.state.playing, t.listening()]).toEqual([null, 0]);
  });

  it('is not started by a session that ended while the campaigns were read', async () => {
    const t = table([SEA]);
    const hosting = t.host('hosting');
    void t.host('idle');
    await hosting;
    expect(t.state.playing).toBeNull();
  });
});

describe("finding Atlas's campaigns", () => {
  const file = (path: string, content: string) => ({ path, content });
  const vault = (...files: Array<{ path: string; content: string }>) => ({ vault: { getFiles: () => files, cachedRead: (of: { content: string }) => Promise.resolve(of.content) } }) as never;

  it('reads their files, the one played last first, and skips what is none', async () => {
    const app = vault(
      file('atlas-vtt/campaigns/Sand/campaign.json', '{"id":"sand","name":"Sand"}'), file('atlas-vtt/campaigns/Sea/campaign.json', '{"id":"sea","name":"Sea","lastPlayed":20}'),
      file('atlas-vtt/campaigns/Broken/campaign.json', '{'), file('atlas-vtt/campaigns/Odd/campaign.json', '{"id":5,"name":"Odd"}'), file('notes/campaign.json', '{"id":"note","name":"Note"}'),
    );
    expect(await campaignsIn(app)).toEqual([SEA, { ...SAND, lastPlayed: 0 }]);
    expect(['atlas-vtt/campaigns/Sea/campaign.json', 'atlas-vtt/campaigns/Sea/characters.json', 'x/atlas-vtt/campaigns/Sea/campaign.json'].map(isCampaignFile)).toEqual([true, false, false]);
  });

  it("finds the switch in the running Atlas's online part, and none in an Atlas without it", () => {
    const campaigns = { playing: () => null, play: () => undefined, stop: () => undefined };
    expect(campaignSwitch({ _children: [{}, { online: { campaigns } }] })).toBe(campaigns);
    for (const atlas of [undefined, {}, { _children: null }, { _children: [{ online: { campaigns: { play: () => undefined } } }] }]) expect(campaignSwitch(atlas)).toBeNull();
  });
});
