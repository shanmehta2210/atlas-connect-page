import { Curtain } from '../app/online/atlas/curtain';
import { obsidianStatblocks } from './statblockSource';
import { Notice, type Plugin } from 'obsidian';
import type { AtlasApi, AtlasExtension, Disposer } from '@atlas-vtt/api-types';
import { sessionDeps } from '../app/online/atlas/sessionDeps';
import { isInSession, joinedSessionStore } from '../app/online/obsidian/joinedSessionStore';
import { openJoinSessionModal } from '../app/online/obsidian/ui/JoinSessionModal';
import { OnlineSessionService, type Deps } from '../app/online/OnlineSessionService';
import { registerGmUi } from '../app/online/gm-ui/registerGmUi';
import { isHosting, pickHandout, pickPerson, pickScenePicture, registerOnline } from '../app/online/registerOnline';
import { handouts } from '../app/online/handouts';
import { stage } from '../app/online/stage';
import { askEntrance, openTitleCard } from '../app/online/ui/stageModals';
import { atlasMoods } from './atlasMoods';
import type { StageMemory } from '../app/online/stage';
import { openPlayersView, PLAYERS_VIEW_LABEL, playersViewEnv, type PlayersViewEnv } from '../app/online/players-view/playersViewEnv';
import { presentedSceneSummaries } from '../app/online/ui/presentedSceneSummary';
import { ResourceVisibilityStore, resourceVisibilityFile } from '../app/online/scene/resourceVisibility';
import { SHARE_PROPERTY } from '../app/online/sharing/model/shareRule';
import { PeopleBook } from '../app/online/sharing/people/PeopleBook';
import type { SharingLifetime } from '../app/online/sharing/sharingLifetime';
import { need } from './capabilities';
import { canShare, startConnectSharing } from './connectSharing';
import { connectStorage } from './connectStorage';
import { onlineSessionStore } from '../app/online/onlineSessionStore';
import { campaignsIn, campaignSwitch, isCampaignFile, playCampaignWhileHosting } from './stockCampaign';
import { ConditionTexts, withConditionTexts } from './conditionTexts';
import { registerConditions } from './conditionsWindow';
import type { HeroNumbers } from './heroNumbers';
import { lanNeighbours } from './lanNeighbours';
import { createPeerHost } from '../app/online/transport/PeerTransport';
import { hostByBothWays } from '../app/online/transport/waysIn';
import { secondWayIn } from './door/secondWayIn';
import { TableLog } from './stockUi/tableLog';
import { registerSessionCheck } from './sessionCheckWindow';
import type { MigrationSettings } from './migrateFromFork';
import { migrationGate, startMigration, type MigrationStart } from './startMigration';
import { startJoining, type JoinSettings } from './startJoining';
import { tabletopBoard, tabletopMinis } from './tabletopMinis';
import { AtlasSound } from './atlasSound';
import type { MusicChoice } from '../app/online/music/MusicSender';
import { resourceVisibilityForMap } from '../app/online/gm-ui/resourceVisibilitySection';

export interface ConnectOptions {
  /** Connect's own settings (`ConnectSettingsStore`). */
  settings: JoinSettings;
  /** The numbers heroes keep beside their abilities (`ConnectSettingsStore`); without it they hold for the session. */
  heroes?: HeroNumbers;
  /** Replaces parts of the hosting deps; tests pass an in-memory host and table. */
  hosting?: Partial<Deps>;
  /** The plugin's player key per GM host, so an Atlas reload keeps them; the join service makes its own without. */
  playerKeys?: (hostId: string) => string;
  /** What sharing hears for the plugin's lifetime (`sharingLifetime`, made in `onload`). */
  lifetime: SharingLifetime;
  /** Told whether the bound Atlas can share notes and maps (the settings tab says so when it cannot); null once it is gone. */
  sharing?: (available: boolean | null) => void;
  /** How scene pictures were shown last, and the title cards the GM keeps; without it they are forgotten with Obsidian. */
  stageMemory?: { get(): StageMemory; set(memory: StageMemory): void };
  /** The store the fork's data is brought into (`ConnectSettingsStore`); without it nothing is migrated. */
  migration?: MigrationSettings;
  /** Replaces the migration's notices and image caches; tests pass their own. */
  migrationStart?: MigrationStart;
}

/** Hosting needs the presented scene, the views, the rules, Atlas's settings and a storage folder. */
const HOSTING = ['views', 'presentation', 'rules', 'settings', 'storage'] as const;

function canHost(api: AtlasApi, atlas: AtlasExtension): boolean {
  return HOSTING.every((capability) => need(api, atlas, capability) !== null);
}

interface Hosting {
  service: OnlineSessionService | null;
  stop: Disposer;
}

/** Hosting online sessions: the session service, its commands, the status bar item and the presentation target. */
async function startHosting(plugin: Plugin, api: AtlasApi, atlas: AtlasExtension, options: ConnectOptions, gone: () => boolean, sound: AtlasSound): Promise<Hosting> {
  const paths = await connectStorage(api, atlas);
  // Atlas went (and may be back) while the folder was asked for: a newer setup owns the service and the commands.
  if (!paths || gone()) return { service: null, stop: () => undefined };
  const people = PeopleBook.forApp(plugin.app, paths);
  // What players see of each resource per token and statblock: the GM's choices, kept beside Connect's other files.
  const storage = need(api, atlas, 'storage');
  const adapter = plugin.app.vault.adapter;
  const resourceVisibility = storage ? new ResourceVisibilityStore(resourceVisibilityFile(async () => `${await storage.folder()}/resource-visibility.json`, adapter)) : undefined;
  void resourceVisibility?.load();
  // The Tabletop extension's 3D minis, when it is installed: players see them on the tokens they are sent.
  const minis = tabletopMinis(plugin.app);
  // And its 3D board, for players who show it.
  const board = tabletopBoard(plugin.app);
  // Players see black while the curtain is down: Atlas 0.12's own (its player window bar) or Connect's command.
  const curtain = new Curtain(plugin.app);
  const asAtlas = sessionDeps(atlas, { dice: need(api, atlas, 'dice'), lasers: need(api, atlas, 'lasers'), lighting: need(api, atlas, 'lighting'), tokens: need(api, atlas, 'tokens'), sceneTabs: api.has('scene-tabs'), statblocks: obsidianStatblocks(plugin.app, plugin.manifest.dir ? `${plugin.manifest.dir}/items.json` : null), ...(options.heroes ? { heroes: options.heroes } : {}) });
  const texts = new ConditionTexts(plugin.app);
  // Players' abilities go into Atlas's table log, and rolls the GM kept to themself can be shown from it.
  const tableLog = new TableLog(plugin.app, { isPrivate: (id) => service.isPrivateRoll(id), show: (id) => service.showRoll(id) });
  const moods = atlasMoods(plugin.app);
  if (options.stageMemory) stage.useMemory(options.stageMemory.get(), (memory) => options.stageMemory?.set(memory));
  const music: MusicChoice = {
    on: () => options.settings.get().music,
    set: (on) => options.settings.set({ music: on }),
    subscribe: (listener) => options.settings.onChange(listener),
  };
  const deps: Deps = {
    ...asAtlas,
    music: { sound, wanted: music },
    createHost: (hosting) => hostByBothWays(createPeerHost({ ...hosting, neighbours: lanNeighbours }), secondWayIn(options.settings.get().secondWay)),
    tableLog: (note) => tableLog.write(note),
    conditions: (mapPath) => withConditionTexts(asAtlas.conditions?.(mapPath) ?? [], texts),
    conditionText: (name) => texts.of(name),
    watchResources: (listener) => {
      const stops = [asAtlas.watchResources?.(listener), texts.onChange(listener)];
      return () => { for (const stop of stops) stop?.(); };
    },
    playerViewSettings: {
      getLocalPlayerViewSettings: () => ({ ...asAtlas.playerViewSettings.getLocalPlayerViewSettings(), curtain: curtain.down() }),
      onChange: (listener) => {
        const stops = [asAtlas.playerViewSettings.onChange(listener), curtain.subscribe(listener)];
        return () => { for (const stop of stops) stop(); };
      },
    },
    people, isJoined: () => isInSession(joinedSessionStore.getState()), ...(resourceVisibility ? { resourceVisibility } : {}), minis, board, attachBoard: (session) => board.attachSession(session), ...options.hosting,
  };
  // "Players see" on Tabletop's board: the Edit Token section's choices, read in the GM's view holding the map.
  const shownResources = deps.resources;
  if (resourceVisibility && shownResources) {
    deps.resourceShows = (mapPath, tokenId) => resourceVisibilityForMap({ views: atlas.views, store: resourceVisibility, resources: shownResources }, mapPath, tokenId);
  }
  const service: OnlineSessionService = new OnlineSessionService(plugin.app, options.settings, deps);
  // Atlas's UI slots (toolbar, palette, menus, panel) when this Atlas has them; the commands and the modal run a session either way.
  const ui = need(api, atlas, 'ui');
  const resources = deps.resources;
  const gmUi = ui ? registerGmUi({ ui, presentation: atlas.presentation, views: atlas.views, on: atlas.on.bind(atlas) }, service, {
    presented: deps.presented, joinSession: () => openJoinSessionModal(plugin.app), openPlayersView: () => openPlayersView(plugin.app),
    askEntrance: (from) => { void askEntrance(plugin.app, from, moods, (asked) => stage.enter(asked)); }, stage,
    ...(resourceVisibility && resources ? { resourceVisibility: { store: resourceVisibility, resources } } : {}),
  }) : undefined;
  const { vault } = plugin.app;
  const stopCampaign = playCampaignWhileHosting({
    campaign: () => campaignSwitch(plugin.app.plugins?.plugins?.['atlas-vtt']),
    campaigns: () => campaignsIn(plugin.app),
    chosen: () => options.settings.get().campaign,
    onChange: (listener) => {
      const stopSettings = options.settings.onChange(listener);
      const files = [vault.on('create', (file) => { if (isCampaignFile(file.path)) listener(); }), vault.on('delete', (file) => { if (isCampaignFile(file.path)) listener(); })];
      return () => {
        stopSettings();
        for (const file of files) vault.offref(file);
      };
    },
    hosting: { state: () => onlineSessionStore.getState(), subscribe: (listener) => onlineSessionStore.subscribe(listener) },
    notify: (name) => { new Notice(`Campaign "${name}": tokens marked as player characters keep their values on every map.`); },
  });
  const stopOnline = registerOnline(plugin, service, { presentation: atlas.presentation, splitParty: api.has('scene-tabs'), curtain, music, moods, ...(gmUi ? { gmUi } : {}) });
  // The pane with what players see: Obsidian's from the start, working from here on.
  const view: PlayersViewEnv = {
    service, curtain, handouts, presentation: atlas.presentation, views: atlas.views, summaries: presentedSceneSummaries(deps.presented, atlas.views),
    pageUrl: () => options.settings.get().playerPageUrl, pickHandout: () => pickHandout(plugin.app),
    stage, music, pickPicture: () => pickScenePicture(plugin.app, atlas.presentation, moods), pickPerson: () => pickPerson(plugin.app),
    writeTitleCard: () => openTitleCard(plugin.app, stage, isHosting),
  };
  playersViewEnv.setState({ env: view });
  plugin.addCommand({ id: 'players-view', name: PLAYERS_VIEW_LABEL, callback: () => openPlayersView(plugin.app) });
  const stopConditions = registerConditions(plugin, { views: atlas.views, rules: atlas.rules, ...(ui ? { ui } : {}) }, texts);
  const stopCheck = registerSessionCheck(plugin, {
    settings: () => options.settings.get(), atlas,
    atlasVersion: () => {
      const running = plugin.app.plugins?.plugins?.['atlas-vtt'] as { manifest?: { version?: unknown } } | undefined;
      return typeof running?.manifest?.version === 'string' ? running.manifest.version : null;
    },
  });
  return {
    service,
    stop: () => {
      plugin.removeCommand('players-view');
      if (playersViewEnv.getState().env === view) playersViewEnv.setState({ env: null });
      stopCheck();
      stopConditions();
      texts.dispose();
      tableLog.dispose();
      gmUi?.();
      stopOnline();
      stopCampaign();
      curtain.dispose();
      minis.dispose();
      board.dispose();
    },
  };
}

/** Starts every Connect feature this Atlas supports; the returned disposer stops them all (Atlas unloaded or Connect unloading). */
export function startConnect(plugin: Plugin, atlas: AtlasExtension, api: AtlasApi, options: ConnectOptions): Disposer {
  const stops: Disposer[] = [];
  let disposed = false;
  const gone = (): boolean => disposed;
  const keep = (stop: Disposer): void => {
    // Atlas may have gone while a feature was still starting: it stops at once.
    if (disposed) stop();
    else stops.push(stop);
  };
  // Sharing never travels in bundles: as soon as this Atlas can strip note properties, `atlas-share` is stripped from
  // exports and installs, whatever else Connect can start. Atlas remembers the key, so it stays stripped while Connect
  // is not loaded; the disposer would make Atlas forget it, so it is never called (ruling I5).
  need(api, atlas, 'bundles')?.stripNoteProperties([SHARE_PROPERTY]);
  // The fork's device keys are brought over before joining can make new ones; hosting and sharing wait for the rest.
  const migration = migrationGate(plugin, () => startMigration(plugin.app, api, atlas, options.migration, options.migrationStart));
  keep(migration.stop);
  // Joining needs no Atlas map and no capability, so it starts for every Atlas Connect binds to.
  const joining = startJoining(plugin, atlas, api, options.settings, options.playerKeys);
  keep(joining.stop);
  let sessions: Promise<OnlineSessionService | null> = Promise.resolve(null);
  if (canHost(api, atlas)) {
    // Before anything can play: Atlas's music is only noticed as it starts.
    const sound = new AtlasSound();
    sound.start();
    keep(() => sound.stop());
    // A binding that ended before the migration let it start never starts (`ready` is false).
    const hosting = migration.ready.then((ok) => (ok ? startHosting(plugin, api, atlas, options, gone, sound) : { service: null, stop: () => undefined }));
    sessions = hosting.then((started) => {
      keep(started.stop);
      return started.service;
    }, (error: unknown) => {
      console.error('[Atlas VTT Connect] Could not start hosting online sessions:', error);
      return null;
    });
  }
  const sharing = canShare(api, atlas);
  options.sharing?.(sharing);
  if (sharing) {
    const start = { joins: joining.service, sessions, settings: options.settings, lifetime: options.lifetime, gone };
    migration.ready.then((ok) => (ok ? startConnectSharing(plugin, api, atlas, start) : () => undefined)).then(keep, (error: unknown) => {
      console.error('[Atlas VTT Connect] Could not start sharing notes and maps:', error);
    });
  }
  return () => {
    disposed = true;
    for (const stop of stops.splice(0).reverse()) stop();
    options.sharing?.(null);
  };
}
