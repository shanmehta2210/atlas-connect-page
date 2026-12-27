/** What the "Players' view" pane works with. The pane is Obsidian's and may be there before Atlas is: until then it has none of it. */
import type { App } from 'obsidian';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { PresentationApi, ViewsApi } from '@atlas-vtt/api-types';
import type { Curtain } from '../atlas/curtain';
import type { Handouts } from '../handouts';
import type { MusicChoice } from '../music/MusicSender';
import type { Stage } from '../stage';
import type { OnlineSessionService } from '../OnlineSessionService';
import type { PresentedSceneSummaries } from '../ui/presentedSceneSummary';

export const PLAYERS_VIEW_TYPE = 'atlas-connect-players-view';
export const PLAYERS_VIEW_LABEL = "Players' view";

export interface PlayersViewEnv {
  service: Pick<OnlineSessionService, 'start' | 'stop' | 'allow' | 'deny' | 'watch' | 'lines' | 'hasPrivateRoll' | 'showRoll' | 'hearsMusic'>;
  /** The player page's address now. */
  pageUrl(): string;
  presentation: Pick<PresentationApi, 'current' | 'present' | 'subscribe'>;
  views: Pick<ViewsApi, 'active' | 'list' | 'subscribe'>;
  summaries: PresentedSceneSummaries;
  curtain: Pick<Curtain, 'setOwn' | 'ownDown' | 'down' | 'subscribe'>;
  handouts: Pick<Handouts, 'current' | 'show' | 'subscribe'>;
  /** Lets the GM pick an image and shows it to players. */
  pickHandout(): void;
  stage: Pick<Stage, 'picture' | 'showPicture' | 'people' | 'tellName' | 'removePerson' | 'cards' | 'endCards' | 'subscribe'>;
  /** Whether players hear Atlas's music. */
  music: MusicChoice;
  /** Lets the GM pick the picture of a place and lays it over the players' map. */
  pickPicture(): void;
  /** Lets the GM pick someone's picture, and stands them in the scene. */
  pickPerson(): void;
  /** Opens the window title cards are written in. */
  writeTitleCard(): void;
}

export const playersViewEnv: StoreApi<{ env: PlayersViewEnv | null }> = createStore<{ env: PlayersViewEnv | null }>(() => ({ env: null }));

/** Brings the pane to the front, or opens one beside the pane in front; that one stays the active one. */
export function openPlayersView(app: App): void {
  const { workspace } = app;
  const [open] = workspace.getLeavesOfType(PLAYERS_VIEW_TYPE);
  if (open) {
    void workspace.revealLeaf(open);
    return;
  }
  void workspace.getLeaf('split', 'vertical').setViewState({ type: PLAYERS_VIEW_TYPE, active: false });
}
