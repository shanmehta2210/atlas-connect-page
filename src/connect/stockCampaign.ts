/**
 * Atlas's campaign, played while Connect hosts. While a campaign is played, Atlas keeps the values of each token marked
 * as a player character (hit points, Hope) the same on every map, in the campaign's own file; but it plays one only for
 * its own online table. Connect's session is a table too: what players mark on their sheets then still stands on the
 * next map. One that is played already, by a table of Atlas's own, is left alone.
 */
import type { App } from 'obsidian';
import type { HostingState } from './hostClaim';

/** Atlas's switch for the campaign that is played (`CampaignPlay`). */
export interface PlayedCampaign {
  playing(): string | null;
  play(id: string): void;
  stop(): void;
}

export interface Campaign {
  id: string;
  name: string;
  /** When it was played last; 0 where it never was. */
  lastPlayed: number;
}

/** The choice in Connect's settings: a campaign's id, the one played last, or none. */
export const LAST_CAMPAIGN = 'auto';
export const NO_CAMPAIGN = 'off';

const CAMPAIGN_FILE = /^atlas-vtt\/campaigns\/[^/]+\/campaign\.json$/;

type Rec = Record<string, unknown>;
const isRec = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The switch of the running Atlas, kept by its online part, a child component of the plugin; null on an Atlas without one. */
export function campaignSwitch(atlas: unknown): PlayedCampaign | null {
  const children: unknown[] = isRec(atlas) && Array.isArray(atlas._children) ? atlas._children : [];
  for (const child of children) {
    const found = isRec(child) && isRec(child.online) ? child.online.campaigns : undefined;
    if (isRec(found) && ['playing', 'play', 'stop'].every((name) => typeof found[name] === 'function')) return found as unknown as PlayedCampaign;
  }
  return null;
}

export const isCampaignFile = (path: string): boolean => CAMPAIGN_FILE.test(path);

/** The vault's campaigns, the one played last first. */
export async function campaignsIn(app: Pick<App, 'vault'>): Promise<Campaign[]> {
  const found = await Promise.all(app.vault.getFiles().filter((file) => isCampaignFile(file.path)).map(async (file): Promise<Campaign[]> => {
    try {
      const data: unknown = JSON.parse(await app.vault.cachedRead(file));
      if (!isRec(data) || typeof data.id !== 'string' || !data.id || typeof data.name !== 'string') return [];
      return [{ id: data.id, name: data.name, lastPlayed: typeof data.lastPlayed === 'number' ? data.lastPlayed : 0 }];
    } catch {
      // Not readable: Atlas shows no such campaign either.
      return [];
    }
  }));
  return found.flat().sort((a, b) => b.lastPlayed - a.lastPlayed || a.name.localeCompare(b.name));
}

export interface CampaignDeps {
  campaign(): PlayedCampaign | null;
  campaigns(): Promise<readonly Campaign[]>;
  /** The choice in the settings (`LAST_CAMPAIGN`, `NO_CAMPAIGN` or an id). */
  chosen(): string;
  /** Calls back when the choice, or the vault's campaigns, may have changed; returns the stop. */
  onChange(listener: () => void): () => void;
  hosting: HostingState;
  /** Tells the GM which campaign is played now. */
  notify?(name: string): void;
}

/** Plays the chosen campaign for as long as the session is hosted; returns the stop. */
export function playCampaignWhileHosting(deps: CampaignDeps): () => void {
  /** The campaign played for this session. */
  let ours: string | null = null;
  let hosted = false;
  let turn = 0;
  const stop = (): void => {
    turn += 1;
    if (ours === null) return;
    const campaign = deps.campaign();
    if (campaign?.playing() === ours) campaign.stop();
    ours = null;
  };
  const play = async (): Promise<void> => {
    const chosen = deps.chosen();
    if (chosen === NO_CAMPAIGN) {
      stop();
      return;
    }
    const asked = ++turn;
    const found = await deps.campaigns();
    if (asked !== turn) return;
    // The one that is played stays the last one played: a newer file does not take the session over.
    const next = chosen === LAST_CAMPAIGN ? found.find(({ id }) => id === ours) ?? found[0] : found.find(({ id }) => id === chosen);
    const campaign = deps.campaign();
    const now = campaign?.playing() ?? null;
    if (!campaign || !next || (now !== null && now !== ours && now !== next.id)) return;
    if (ours === next.id && now === ours) return;
    ours = next.id;
    if (now !== next.id) campaign.play(next.id);
    deps.notify?.(next.name);
  };
  const follow = (): void => {
    const now = deps.hosting.state().status === 'hosting';
    if (now === hosted) return;
    hosted = now;
    if (now) void play();
    else stop();
  };
  follow();
  const stops = [deps.hosting.subscribe(follow), deps.onChange(() => { if (hosted) void play(); })];
  return () => {
    for (const end of stops) end();
    stop();
  };
}
