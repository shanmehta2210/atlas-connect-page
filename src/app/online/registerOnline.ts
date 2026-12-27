import { Notice, type App, type Plugin } from 'obsidian';
import type { Disposer, PresentationApi } from '@atlas-vtt/api-types';
import { onlineSessionStore, type OnlineSessionState } from './onlineSessionStore';
import type { OnlineSessionService } from './OnlineSessionService';
import { tabBadge } from './gm-ui/tabBadge';
import { EVERYONE_BACK_COMMAND } from './split/splitCopy';
import { canBringEveryoneBack } from './splitStore';
import type { Curtain } from './atlas/curtain';
import type { MusicChoice } from './music/MusicSender';
import { CLEAR_TEMPLATES_LABEL, CURTAIN_DOWN_LABEL, MUSIC_OFF_LABEL, MUSIC_ON_LABEL, ONLINE_SESSION_LABEL, SHOW_HANDOUT_LABEL, SHOW_LAST_ROLL_LABEL, START_SESSION_LABEL, SHOW_PICTURE_LABEL, PERSON_LABEL, STOP_HANDOUT_LABEL, STOP_PICTURE_LABEL, STOP_SESSION_LABEL, STOP_TITLE_CARD_LABEL, TITLE_CARD_LABEL } from './ui/onlineCopy';
import { HandoutModal } from './ui/handoutModal';
import { handouts } from './handouts';
import { stage } from './stage';
import { askPerson, askScene, openTitleCard } from './ui/stageModals';
import type { AtlasMoods } from '../../connect/atlasMoods';
import { openOnlineSession, type PanelOpener } from './ui/openOnlineSession';

/** The presentation target Connect holds while hosting: Atlas's eye then presents to online players. */
export const ONLINE_TARGET = { id: 'atlas-vtt-connect', label: 'online players', isActive: (): boolean => true } as const;

export interface RegisterOnlineOptions {
  presentation: Pick<PresentationApi, 'addTarget' | 'current'>;
  /** Atlas has scene tabs (`scene-tabs`): the split party's command, and the target badges the tabs players see. */
  splitParty?: boolean;
  /** Atlas's UI slots, when it has them: "Online session…" then opens the panel in a map view. */
  gmUi?: PanelOpener;
  /** The curtain: a command lowers or lifts Connect's own, which blacks out every player's scene. */
  curtain?: Curtain;
  /** Whether players hear Atlas's music: commands turn it on and off. */
  music?: MusicChoice;
  /** Atlas's moods, one of which may begin with a scene picture. */
  moods: AtlasMoods;
}

export const isHosting = (): boolean => onlineSessionStore.getState().status === 'hosting';

/** The GM picks an image of the vault, and players are shown it. */
export function pickHandout(app: App): void {
  new HandoutModal(app, (file) => {
    handouts.show({ path: file.path, title: file.basename });
    new Notice(`Showing ${file.basename} to your players.`);
  }).open();
}

/** The GM picks the picture of a place and names it, and it lies over the players' map, the heroes' portraits under it. */
export function pickScenePicture(app: App, presentation: Pick<PresentationApi, 'current'>, moods: AtlasMoods): void {
  if (!presentation.current()) {
    new Notice('Show your players a map first: the picture goes over it, and their sheets stay open.');
    return;
  }
  new HandoutModal(app, (file) => {
    void askScene(app, stage.lookOf(file.path), moods, (look) => {
      stage.showPicture({ path: file.path, ...look });
      if (look.mood) moods.play(look.mood);
    });
  }, { placeholder: 'Pick the picture of a place', first: stage.recent() }).open();
}

/** The GM picks someone's picture and names them, and they stand in the scene over the heroes. */
export function pickPerson(app: App): void {
  new HandoutModal(app, (file) => askPerson(app, { path: file.path, name: file.basename }, (asked) => stage.addPerson(asked)), { placeholder: 'Pick a picture of whoever they meet' }).open();
}

function statusText(state: OnlineSessionState): string {
  const connected = state.players.filter((player) => player.status === 'admitted').length;
  const waiting = state.players.filter((player) => player.status === 'pending').length;
  return `Online · ${connected} ${connected === 1 ? 'player' : 'players'}${waiting ? ` · ${waiting} waiting` : ''}${stage.picture() ? ' · scene picture' : ''}${stage.cards() ? ' · title card' : ''}`;
}

interface StatusItem {
  item: HTMLElement;
  /** What a click does for the current binding; nothing between bindings. */
  open: () => void;
}

/**
 * One status bar item per plugin, kept across bindings: Obsidian frees an item only when the plugin unloads, so a new
 * one per Atlas reload would pile up (final review M13). Between bindings it is hidden and does nothing.
 */
const statusItems = new WeakMap<Plugin, StatusItem>();

function statusItemOf(plugin: Plugin): StatusItem {
  const known = statusItems.get(plugin);
  if (known) return known;
  const item = plugin.addStatusBarItem();
  item.addClass('mod-clickable');
  const status: StatusItem = { item, open: () => undefined };
  item.addEventListener('click', () => status.open());
  statusItems.set(plugin, status);
  return status;
}

/**
 * The commands, the status bar item and the presentation target, for as long as Atlas is connected. The
 * returned disposer stops the session and removes them all; Connect binds again when Atlas comes back.
 * "Present to players" and "Stop presenting" are Atlas's own commands: they present to this target.
 */
export function registerOnline(plugin: Plugin, service: OnlineSessionService, options: RegisterOnlineOptions): Disposer {
  const commands = ['online-session', 'start-online-session', 'stop-online-session'];
  plugin.addCommand({ id: 'online-session', name: `${ONLINE_SESSION_LABEL}…`, callback: () => openOnlineSession(plugin.app, options.gmUi) });
  plugin.addCommand({
    id: 'start-online-session',
    name: START_SESSION_LABEL,
    checkCallback: (checking) => {
      const { status } = onlineSessionStore.getState();
      if (status === 'hosting' || status === 'starting') return false;
      if (!checking) void service.start();
      return true;
    },
  });
  plugin.addCommand({
    id: 'stop-online-session',
    name: STOP_SESSION_LABEL,
    checkCallback: (checking) => {
      if (onlineSessionStore.getState().status !== 'hosting') return false;
      if (!checking) service.stop();
      return true;
    },
  });

  if (options.splitParty) {
    commands.push('everyone-back');
    plugin.addCommand({
      id: 'everyone-back',
      name: EVERYONE_BACK_COMMAND,
      checkCallback: (checking) => {
        if (!canBringEveryoneBack(options.presentation)) return false;
        if (!checking) service.everyoneBack();
        return true;
      },
    });
  }

  const { curtain } = options;
  if (curtain) {
    commands.push('toggle-curtain');
    plugin.addCommand({
      id: 'toggle-curtain',
      name: CURTAIN_DOWN_LABEL,
      checkCallback: (checking) => {
        if (onlineSessionStore.getState().status !== 'hosting') return false;
        if (!checking) curtain.setOwn(!curtain.ownDown);
        return true;
      },
    });
  }

  const { music } = options;
  if (music) {
    commands.push('share-music', 'keep-music');
    for (const [id, name, on] of [['share-music', MUSIC_ON_LABEL, true], ['keep-music', MUSIC_OFF_LABEL, false]] as const) {
      plugin.addCommand({
        id,
        name,
        checkCallback: (checking) => {
          if (onlineSessionStore.getState().status !== 'hosting' || music.on() === on) return false;
          if (!checking) music.set(on);
          return true;
        },
      });
    }
  }

  // Handouts: an image from the vault shown to every player, until the GM takes it away or stops hosting.
  commands.push('show-last-roll', 'show-handout', 'stop-handout', 'clear-templates', 'show-scene-picture', 'stop-scene-picture', 'show-person', 'title-card', 'stop-title-card');
  // The picture of a place over the players' map, for scenes without one.
  plugin.addCommand({
    id: 'show-scene-picture',
    name: SHOW_PICTURE_LABEL,
    checkCallback: (checking) => {
      if (onlineSessionStore.getState().status !== 'hosting') return false;
      if (!checking) pickScenePicture(plugin.app, options.presentation, options.moods);
      return true;
    },
  });
  plugin.addCommand({
    id: 'stop-scene-picture',
    name: STOP_PICTURE_LABEL,
    checkCallback: (checking) => {
      if (onlineSessionStore.getState().status !== 'hosting' || !stage.picture()) return false;
      if (!checking) stage.showPicture(null);
      return true;
    },
  });
  plugin.addCommand({
    id: 'show-person',
    name: PERSON_LABEL,
    checkCallback: (checking) => {
      if (!stage.picture()) return false;
      if (!checking) pickPerson(plugin.app);
      return true;
    },
  });
  // Title cards are written before the session too.
  plugin.addCommand({ id: 'title-card', name: TITLE_CARD_LABEL, callback: () => openTitleCard(plugin.app, stage, isHosting) });
  plugin.addCommand({
    id: 'stop-title-card',
    name: STOP_TITLE_CARD_LABEL,
    checkCallback: (checking) => {
      if (!stage.cards()) return false;
      if (!checking) stage.endCards();
      return true;
    },
  });
  plugin.addCommand({
    id: 'clear-templates',
    name: CLEAR_TEMPLATES_LABEL,
    checkCallback: (checking) => {
      if (onlineSessionStore.getState().status !== 'hosting' || !service.hasTemplates()) return false;
      if (!checking) service.clearTemplates();
      return true;
    },
  });
  plugin.addCommand({
    id: 'show-last-roll',
    name: SHOW_LAST_ROLL_LABEL,
    checkCallback: (checking) => {
      if (!service.hasPrivateRoll()) return false;
      if (!checking) service.showRoll();
      return true;
    },
  });
  plugin.addCommand({
    id: 'show-handout',
    name: SHOW_HANDOUT_LABEL,
    checkCallback: (checking) => {
      if (onlineSessionStore.getState().status !== 'hosting') return false;
      if (!checking) pickHandout(plugin.app);
      return true;
    },
  });
  plugin.addCommand({
    id: 'stop-handout',
    name: STOP_HANDOUT_LABEL,
    checkCallback: (checking) => {
      if (onlineSessionStore.getState().status !== 'hosting' || !handouts.current()) return false;
      if (!checking) handouts.show(null);
      return true;
    },
  });

  // With scene tabs the eye of each tab players see is badged while the party is split ("2 players").
  const target = options.splitParty ? { ...ONLINE_TARGET, tabBadge: tabBadge(options.presentation) } : ONLINE_TARGET;
  const status = statusItemOf(plugin);
  const { item } = status;
  const open = (): void => openOnlineSession(plugin.app, options.gmUi);
  status.open = open;
  let stopTarget: Disposer | null = null;
  const render = (): void => {
    const state = onlineSessionStore.getState();
    item.toggle(state.status === 'hosting');
    item.setText(statusText(state));
    // Held while hosting, so Atlas's eye presents to online players; otherwise it opens the player window.
    if (state.status === 'hosting') stopTarget ??= options.presentation.addTarget(target);
    else {
      stopTarget?.();
      stopTarget = null;
    }
  };
  render();
  const unsubscribe = onlineSessionStore.subscribe(render);
  const stopStage = stage.subscribe(render);
  return () => {
    unsubscribe();
    stopStage();
    service.stop();
    service.release();
    stopTarget?.();
    stopTarget = null;
    // A newer binding may own the item already; only this binding's own state is taken down.
    if (status.open === open) {
      status.open = () => undefined;
      item.toggle(false);
    }
    for (const id of commands) plugin.removeCommand(id);
  };
}
