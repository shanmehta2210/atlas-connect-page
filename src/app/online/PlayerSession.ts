/**
 * The player's side of an online session: join a GM, wait for approval, keep
 * the player list, and reconnect after a drop. Shared with the web player page,
 * so it imports nothing from Obsidian.
 */
import type { DiceLook } from './diceLook';
import type { DiceSelection } from '@atlas-vtt/shared/rules';
import { decodeControl, encodeControl, type DeviceProof, type PresencePlayer, type TableProof } from './protocol';
import { PlayerSceneInbox } from './playerSessionScene';
import type { BoardCamera, BoardCutscene, BoardExtras, CutsceneCamera } from './scene/boardTypes';
import { CutsceneExtrasInbox, mergeBoardExtras } from './scene/cutsceneExtrasInbox';
import type { SceneCamera } from './scene/sceneCamera';
import type { PlayerScene, ScenePoint } from './scene/sceneTypes';
import type { DiceLogEntry, OfferedDiceRules, PhysicalRoll, PlayerLaser } from './tools/toolMessages';
import type { AdvantageSide, SheetRefused, SheetRollRef, SheetStateChange, TokenSheet } from '../../../packages/atlas-host/src/sheets/sheets';
import type { SheetPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';
import type { PinNoteAnswer } from './tools/pinNotes';
import type { FontFaceFile } from './tools/textFonts';
import type { DoorRefused } from './tools/doors';
import type { PlayerPing } from './tools/pings';
import type { MapTemplate } from './tools/templates';
import type { MapSpell, SpellChange, SpellRequest } from './tools/spells';
import { isCastName, isSpellAbout, type SpellAbout, isSpellRules, type SpellRules, joinAsks } from './tools/spells';
import type { TemplateChange } from './view/tools/PlayerTools';
import type { ArPose } from './tools/arViews';
import type { ArSurvey } from './tools/arTable';
import { channelPort } from './transport/channelPort';
import { NOBODY_HOSTS, SAME_NETWORK, type ChannelPort, type ClientTransport, type PeerLink, type TransportError } from './transport/types';
import { FUSION_PROTOCOL } from './scene/boardTypes';
import { SceneMarks } from './tools/sceneMarks';

export type PlayerStatus = 'connecting' | 'waiting' | 'admitted' | 'denied' | 'lost';

export interface PlayerSessionState {
  status: PlayerStatus;
  playerId: string | null;
  title: string | null;
  players: PresencePlayer[];
  /**
   * Why the session is denied or lost: a deny reason, `ended`, `replaced`,
   * `unreachable` (never got in), `same-network` (never got in, on the GM's own wifi), `not-open` (nobody hosts under this link) or `connection-lost` (was in, retrying gave up).
   */
  reason: string | null;
}

export const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000] as const;
export const RECONNECT_GIVE_UP_MS = 300_000;

/** The image loader's view of the session: the session only passes assets-channel data through. */
export interface PlayerAssetHandler {
  /** Admitted on a link: `send` reaches the GM's assets channel on that link until `disconnected`. */
  connected(send: (data: string) => void): void;
  receive(data: unknown): void;
  disconnected(): void;
}

/** Sharing between Obsidian clients: gets the assets channel while admitted, beside the image loader. */
export interface PlayerShareHandler {
  connected(port: ChannelPort): void;
  receive(data: unknown): void;
  disconnected(): void;
}

export interface PlayerSessionOptions {
  hostId: string;
  name: string;
  playerKey: string;
  clientVersion: string;
  /** The app that joins: the web page (the default) or Atlas in Obsidian. */
  clientKind?: 'web' | 'obsidian';
  transport: ClientTransport;
  onChange(state: PlayerSessionState): void;
  /** The presented scene changed: a snapshot or patch applied, or null when the GM shows none. */
  onScene?(scene: PlayerScene | null): void;
  /** The GM's latest camera, whatever its scene: the map view uses it once that scene is shown. */
  onCamera?(camera: SceneCamera): void;
  /** The tokens this player may move: the GM's latest `token-control` list; empty once the session is over. */
  onControl?(tokenIds: readonly string[]): void;
  /** The GM refused this player's move of the token; `reason` where the GM gave one (`not-held`: its Atlas is on another map). */
  onMoveRefused?(tokenId: string, reason?: 'not-held' | 'limit' | 'full'): void;
  /** The scene shown was paused (the GM is on another scene) or is live again. */
  onSceneState?(paused: boolean): void;
  /** The dice look the GM's collection throws in for the scene shown (a full look id), or null; the web page ignores it. */
  onDiceLook?(look: string | null): void;
  /** Dice log entries from the GM, newest first; `replay` replaces the log (sent on every admission). */
  onDiceLog?(entries: readonly DiceLogEntry[], replay: boolean): void;
  /** Someone else's laser: its new points, for the scene `sceneId`. */
  onLaser?(laser: PlayerLaser): void;
  /** The sheets of the tokens this player controls (`token-sheets`): their exact numbers and stat blocks. */
  onSheets?(entries: readonly TokenSheet[]): void;
  /** The values of one of those sheets changed, nothing else on it; `seq`: the request of this player it answers. */
  onSheetState?(change: SheetStateChange): void;
  /** Something this player did on their sheet was not done; `seq`: which (none: a roll that added something of the sheet). */
  onSheetRefused?(refused: SheetRefused): void;
  /** Someone else's ping, for the scene `sceneId`. */
  onPing?(ping: PlayerPing): void;
  /**
   * The scene's measures flat on the map (Atlas's kept measures: areas, rulers, templates, spells), whenever they
   * change: worked out from the scene (`SceneMarks`), never sent as a list.
   */
  onTemplates?(sceneId: string, templates: readonly MapTemplate[]): void;
  /**
   * The scene's spells (those kept in its measures, and an instantaneous one while it goes off), whenever they change,
   * and the spells the GM asks of the player's tokens there.
   */
  onSpells?(sceneId: string, spells: readonly MapSpell[], asks: readonly SpellRequest[]): void;
  /** The player's own colour, sent on each admission (null: the one their place gives). */
  color?(): string | null;
  /** The colours of the player's dice; the GM is told on every admission where they picked any. */
  diceLook?(): DiceLook;
  /** The GM's answer to a pin this player opened: its note, or null when it cannot be read. */
  onPinNote?(answer: PinNoteAnswer): void;
  /** A font of the GM's map texts that was asked for (`requestFont`). */
  onFont?(face: FontFaceFile): void;
  /** A door this player wanted open or shut stays as it is. */
  onDoorRefused?(refused: DoorRefused): void;
  /** Whether the GM can send the scene for Tabletop's 3D board (`board-offer`); `dice` when it also takes thrown dice (`diceResults`), with its rules (null for the default). */
  onBoardOffer?(available: boolean, dice?: BoardDiceOffer): void;
  /** The scene's board extras, whole once every part of one `seq` is here; null for none. */
  onBoardExtras?(extras: BoardExtras | null): void;
  /** The GM's 3D camera of the scene, or null. */
  onBoardCamera?(camera: BoardCamera | null): void;
  /** The cutscene running now (again whenever it changes); null when it ends, the link drops, the GM says bye or the player leaves. */
  onCutscene?(cutscene: BoardCutscene | null): void;
  /** The revealed scene of the run's map `key`. */
  onCutsceneScene?(runId: string, key: string, scene: PlayerScene): void;
  /** The board extras of the run's map `key`, whole once every part of one `seq` is here. */
  onCutsceneExtras?(runId: string, key: string, extras: BoardExtras): void;
  /** The GM's camera in a live run. */
  onCutsceneCamera?(runId: string, camera: CutsceneCamera): void;
  /** Whether music of the GM's Atlas plays now. */
  onMusic?(playing: boolean): void;
  /** A piece of it (`music/musicWire.ts`), unchecked; comes only after `sendMusicReady(true)`. */
  onMusicData?(data: unknown): void;
  /** An Obsidian player's device proof for the link's table, sent with every join of this session. */
  device?: DeviceProof;
  /** Gets the assets channel while admitted (the join page's image loader). */
  assets?: PlayerAssetHandler;
  /** Sharing's end of the assets channel (Obsidian clients only). */
  share?: PlayerShareHandler;
}

/** How long the GM may be silent before the link counts as dead: four missed pings. */
const SILENT_LINK_MS = 20_000;

/** The GM takes dice thrown on Tabletop's board (`dice-result`), judged by these rules; null for Atlas's defaults. */
export interface BoardDiceOffer {
  rules: OfferedDiceRules | null;
}

export class PlayerSession {
  private heardAt = 0;
  private silenceTimer: number | null = null;
  state: PlayerSessionState = { status: 'connecting', playerId: null, title: null, players: [], reason: null };
  private link: PeerLink | null = null;
  private started = false;
  private finished = false;
  private wasAdmitted = false;
  private attempt = 0;
  private droppedAt = 0;
  private retryTimer: number | null = null;
  private assetLink: PeerLink | null = null;
  private controlled: readonly string[] = [];
  private tableProof: TableProof | null = null;
  /** The latest board offer took `dice-result`. */
  private takesDiceResults = false;
  /** A cutscene was announced and not yet ended: the next end tells the view. */
  private cutsceneOn = false;
  /** The client asked for the revealed scenes (`cutscene-ready`): asked again on every admission. */
  private cutsceneReady = false;
  private readonly cutsceneExtras = new CutsceneExtrasInbox();
  /** The player wants the GM's music: asked again on every admission. */
  private musicReady = false;
  /** The number of this player's latest request on their sheet. */
  private sheetSeq = 0;

  private readonly inbox: PlayerSceneInbox;
  /** What the views draw of the scene's measures, worked out from each scene as it arrives. */
  private readonly marks = new SceneMarks({
    templates: (sceneId, templates) => this.options.onTemplates?.(sceneId, templates),
    spells: (sceneId, spells, asks) => this.options.onSpells?.(sceneId, spells, asks),
  });

  constructor(private readonly options: PlayerSessionOptions) {
    this.inbox = new PlayerSceneInbox({
      sendResync: (seq) => this.link?.send('control', encodeControl({ v: 1, type: 'scene-resync', seq })),
      onScene: (scene) => { this.options.onScene?.(scene); this.marks.scene(scene); },
      onCamera: (camera) => this.options.onCamera?.(camera),
      onPaused: (paused) => this.options.onSceneState?.(paused),
      onDiceLook: (look) => this.options.onDiceLook?.(look),
    });
  }

  /** Whether the scene shown is paused: the GM is on another scene, so moves are refused. */
  get paused(): boolean {
    return this.inbox.paused;
  }

  /** The presented scene as this player has it; null while the GM shows none. */
  get scene(): PlayerScene | null {
    return this.inbox.scene;
  }

  /** The GM's table proof from the latest admission; null before one or from a GM without a table. */
  get table(): TableProof | null {
    return this.tableProof;
  }

  /** The GM's latest camera; null before the first. */
  get camera(): SceneCamera | null {
    return this.inbox.camera;
  }

  /**
   * Sends one drop of a token for the scene this player has. False when it cannot go
   * (not admitted, no link, no scene), so the drag sends nothing. The GM checks it.
   */
  sendTokenMove(tokenId: string, x: number, y: number): boolean {
    const scene = this.inbox.scene;
    if (this.finished || this.state.status !== 'admitted' || !this.link || !scene) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'token-move', sceneId: scene.sceneId, tokenId, x, y }));
    return true;
  }

  /** Asks the GM to roll; false when it cannot go (not admitted, no link). */
  sendDiceRoll(dice: DiceSelection, modifier: number, advantage?: AdvantageSide): boolean {
    if (this.finished || this.state.status !== 'admitted' || !this.link) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'dice-roll', dice, modifier, ...(advantage ? { advantage } : {}) }));
    return true;
  }

  /** Sends dice thrown on Tabletop's board; false when it cannot go (not admitted, no link, or a GM that takes none). */
  sendDiceResult(result: PhysicalRoll): boolean {
    if (this.finished || this.state.status !== 'admitted' || !this.link || !this.takesDiceResults) return false;
    const { rolls, modifier, label, sheet } = result;
    this.link.send('control', encodeControl({
      v: 1, type: 'dice-result', rolls, modifier, ...(label !== undefined ? { label } : {}), ...(sheet ? { sheet } : {}),
    }));
    return true;
  }

  /** Asks the GM to add a template on the scene the player has, remove one of their own or clear theirs; false when it cannot go. */
  sendTemplate(change: TemplateChange): boolean {
    const scene = this.inbox.scene;
    if (this.finished || this.state.status !== 'admitted' || !this.link || !scene) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'map-template', sceneId: scene.sceneId, ...('add' in change ? { add: change.add } : 'remove' in change ? { remove: change.remove } : { clear: true as const }) }));
    return true;
  }

  /** The player picked their colour: the GM is told (it colours their laser, pings, templates and spells). */
  sendColor(color: string): boolean {
    if (this.finished || this.state.status !== 'admitted' || !this.link) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'player-color', color }));
    return true;
  }

  /** The player picked colours for their dice. */
  sendDiceLook(look: DiceLook): boolean {
    if (this.finished || this.state.status !== 'admitted' || !this.link) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'dice-look', look }));
    return true;
  }

  /** Asks the GM to cast a spell on the scene the player has, take one of theirs off or clear theirs; false when it cannot go. */
  sendSpell(change: SpellChange): boolean {
    const scene = this.inbox.scene;
    if (this.finished || this.state.status !== 'admitted' || !this.link || !scene) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'map-spell', sceneId: scene.sceneId, ...spellParts(change) }));
    return true;
  }

  /** Sends a ping at a world point of the scene the player has; false when it cannot go. */
  sendPing(x: number, y: number): boolean {
    const scene = this.inbox.scene;
    if (this.finished || this.state.status !== 'admitted' || !this.link || !scene) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'map-ping', sceneId: scene.sceneId, x, y }));
    return true;
  }

  /** Asks the GM to open or shut a door of the scene the player has; false when it cannot go. */
  sendDoor(doorId: string, open: boolean): boolean {
    const scene = this.inbox.scene;
    if (this.finished || this.state.status !== 'admitted' || !this.link || !scene) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'map-door', sceneId: scene.sceneId, doorId, open }));
    return true;
  }

  /** Asks the GM for a font of their map texts; false when it cannot go. */
  requestFont(family: string): boolean {
    if (this.finished || this.state.status !== 'admitted' || !this.link) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'font-request', family }));
    return true;
  }

  /** Asks the GM for the note of a readable pin of the scene the player has; false when it cannot go. */
  sendNoteRequest(pinId: string): boolean {
    const scene = this.inbox.scene;
    if (this.finished || this.state.status !== 'admitted' || !this.link || !scene) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'note-request', sceneId: scene.sceneId, pinId }));
    return true;
  }

  /** Asks the GM to roll something on the player's own sheet, by where it is on it; false when it cannot go. */
  sendSheetRoll(tokenId: string, roll: SheetRollRef): boolean {
    if (this.finished || this.state.status !== 'admitted' || !this.link) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'sheet-roll', tokenId, roll }));
    return true;
  }

  /**
   * Asks the GM for something else on the player's own sheet: a box marked, an ability used. Gives the request's number,
   * which the answer names (`onSheetState`, `onSheetRefused`); null when it cannot go.
   */
  sendSheetPlay(tokenId: string, play: SheetPlay): number | null {
    if (this.finished || this.state.status !== 'admitted' || !this.link) return null;
    this.sheetSeq += 1;
    this.link.send('control', encodeControl({ v: 1, type: 'sheet-play', tokenId, play, seq: this.sheetSeq }));
    return this.sheetSeq;
  }

  /** Sends new points of this player's laser for the scene they have; false when it cannot go. */
  sendLaser(points: readonly ScenePoint[], lifted: boolean, dt?: readonly number[], color?: string, size?: number): boolean {
    const scene = this.inbox.scene;
    if (this.finished || this.state.status !== 'admitted' || !this.link || !scene) return false;
    this.link.send('control', encodeControl({
      v: 1, type: 'laser', sceneId: scene.sceneId, points: [...points], lifted, ...(dt ? { dt: [...dt] } : {}), ...(color ? { color } : {}), ...(size !== undefined ? { size } : {}),
    }));
    return true;
  }

  /**
   * This client can draw cutscenes: asks the GM to send (or stop sending) the revealed scenes of the run. Remembered, and
   * asked again on every admission (a reconnect's GM has forgotten it); false when it cannot go now.
   */
  sendCutsceneReady(on: boolean): boolean {
    this.cutsceneReady = on;
    if (this.finished || this.state.status !== 'admitted' || !this.link) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'cutscene-ready', on }));
    return true;
  }

  /** Asks the GM to send Atlas's music, or to stop. Remembered, and asked again on every admission; false when it cannot go now. */
  sendMusicReady(on: boolean): boolean {
    this.musicReady = on;
    if (this.finished || this.state.status !== 'admitted' || !this.link) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'music-ready', on }));
    return true;
  }

  /** The cutscene is over for this client (it ended, the link dropped, the GM left or the player did): the view is told once. */
  private endCutscene(): void {
    this.cutsceneExtras.clear();
    if (!this.cutsceneOn) return;
    this.cutsceneOn = false;
    this.options.onCutscene?.(null);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.update({ status: 'connecting' });
    void this.connect();
  }

  stop(): void {
    this.finished = true;
    this.endWatch();
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.inbox.dispose();
    this.marks.dispose();
    this.endCutscene();
    this.leaveAssets();
    this.link?.send('control', encodeControl({ v: 1, type: 'bye', reason: 'left' }));
    this.link?.close();
  }

  /**
   * The player asks to connect again at once (the page's Reconnect): the link in use, which may look open while carrying
   * nothing, is let go and a new one made now, without waiting for the next retry. False once the session has ended or
   * before the player was ever let in.
   */
  reconnect(): boolean {
    if (this.finished || !this.started || !this.wasAdmitted) return false;
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const old = this.link;
    this.link = null;
    this.endCutscene();
    if (old && this.assetLink === old) this.leaveAssets();
    old?.close();
    this.attempt = 0;
    this.droppedAt = Date.now();
    this.update({ status: 'connecting' });
    void this.connect();
    return true;
  }

  /**
   * The GM pings every 5 seconds. A crash or a dead line closes nothing, so a link silent for `SILENT_LINK_MS` is let go
   * and made anew, as the page's Reconnect does.
   */
  private watchSilence(): void {
    this.heardAt = Date.now();
    if (this.silenceTimer !== null) return;
    this.silenceTimer = window.setInterval(() => {
      if (this.link && Date.now() - this.heardAt > SILENT_LINK_MS) this.reconnect();
    }, 2_000);
  }

  private endWatch(): void {
    if (this.silenceTimer !== null) window.clearInterval(this.silenceTimer);
    this.silenceTimer = null;
  }

  private async connect(): Promise<void> {
    let link: PeerLink;
    try {
      link = await this.options.transport.connect(this.options.hostId);
    } catch (error) {
      const code = (error as Partial<TransportError> | undefined)?.code;
      this.dropped(code === NOBODY_HOSTS ? 'not-open' : code === SAME_NETWORK ? SAME_NETWORK : 'unreachable');
      return;
    }
    if (this.finished) {
      link.close();
      return;
    }
    this.link = link;
    this.watchSilence();
    link.onMessage((channel, data) => {
      this.heardAt = Date.now();
      if (channel === 'control') this.receive(link, data);
      else if (this.assetLink === link && !this.finished) {
        this.options.assets?.receive(data);
        this.options.share?.receive(data);
      }
    });
    link.onClose(() => {
      if (this.assetLink === link) this.leaveAssets();
      if (this.link === link) { this.link = null; this.endCutscene(); this.dropped(); }
    });
    link.send('control', encodeControl({
      v: 1, type: 'join', fusion: FUSION_PROTOCOL, name: this.options.name, playerKey: this.options.playerKey,
      client: { kind: this.options.clientKind ?? 'web', version: this.options.clientVersion },
      ...(this.options.device ? { device: this.options.device } : {}),
    }));
    if (!this.wasAdmitted && this.state.status === 'connecting') this.update({ status: 'waiting' });
  }

  private receive(link: PeerLink, data: unknown): void {
    if (this.finished || this.link !== link) return;
    // The only bytes on this channel, and only for a page that asked.
    if (typeof data !== 'string' && this.musicReady) {
      if (this.state.status === 'admitted') this.options.onMusicData?.(data);
      return;
    }
    const decoded = decodeControl(data);
    this.inbox.invalid(decoded);
    if (decoded.kind !== 'message') return;
    const message = decoded.message;
    if (this.inbox.receive(message)) return;
    switch (message.type) {
      case 'admitted':
        this.wasAdmitted = true;
        this.attempt = 0;
        // A new admission takes no thrown dice until the GM offers them again (it does right after).
        this.takesDiceResults = false;
        if (this.musicReady) link.send('control', encodeControl({ v: 1, type: 'music-ready', on: true }));
        if (this.cutsceneReady) link.send('control', encodeControl({ v: 1, type: 'cutscene-ready', on: true }));
        this.tableProof = message.table ?? null;
        this.update({ status: 'admitted', playerId: message.playerId, title: message.session.title, reason: null });
        {
          const color = this.options.color?.() ?? null;
          if (color) link.send('control', encodeControl({ v: 1, type: 'player-color', color }));
          const look = this.options.diceLook?.() ?? {};
          if (Object.keys(look).length > 0) link.send('control', encodeControl({ v: 1, type: 'dice-look', look }));
        }
        if (this.assetLink !== link) {
          // A repeated admission on the same link must not start the handler over.
          this.assetLink = link;
          this.options.assets?.connected((data) => link.send('assets', data));
          this.options.share?.connected(channelPort(link, 'assets'));
        }
        break;
      case 'denied':
        this.finish('denied', message.reason);
        link.close();
        break;
      case 'presence':
        this.update({ players: message.players });
        break;
      case 'ping':
        link.send('control', encodeControl({ v: 1, type: 'pong', t: message.t }));
        break;
      case 'bye':
        // A newer tab of this player took over, or the GM ended the session.
        this.finish('lost', message.reason === 'replaced' ? 'replaced' : 'ended');
        link.close();
        break;
      case 'token-control':
        this.setControlled(message.tokenIds);
        break;
      case 'token-move-refused':
        this.options.onMoveRefused?.(message.tokenId, message.reason);
        break;
      case 'dice-log':
        this.options.onDiceLog?.(message.entries, message.replay);
        break;
      case 'token-sheets':
        this.options.onSheets?.(message.entries);
        break;
      case 'sheet-state':
        this.options.onSheetState?.({ tokenId: message.tokenId, resources: message.resources, state: message.state, ...(message.seq === undefined ? {} : { seq: message.seq }) });
        break;
      case 'sheet-refused':
        this.options.onSheetRefused?.({ tokenId: message.tokenId, refusal: message.refusal, ...(message.seq === undefined ? {} : { seq: message.seq }) });
        break;
      case 'spell-asks':
        this.marks.asks(message.sceneId, joinAsks(message.asks, message.askWords, message.askRules));
        break;
      case 'spell-flash':
        this.marks.flash(message.sceneId, message.cast);
        break;
      case 'map-refused':
        // Said as a refused move is, with the reason's own words: Atlas is on another map, a limit, a full level.
        this.options.onMoveRefused?.('', message.reason);
        break;
      case 'door-refused':
        this.options.onDoorRefused?.({ sceneId: message.sceneId, doorId: message.doorId, ...(message.reason ? { reason: message.reason } : {}) });
        break;
      case 'font':
        this.options.onFont?.({ family: message.family, data: message.data, ...(message.weight ? { weight: message.weight } : {}), ...(message.style ? { style: message.style } : {}) });
        break;
      case 'pin-note':
        this.options.onPinNote?.({ sceneId: message.sceneId, pinId: message.pinId, note: message.note });
        break;
      case 'map-ping':
        // Only the GM's relays carry `from` and a colour.
        if (message.from !== undefined && message.color !== undefined) {
          this.options.onPing?.({ from: message.from, sceneId: message.sceneId, x: message.x, y: message.y, color: message.color });
        }
        break;
      case 'board-offer':
        // Offered on every admission: a GM hosting anew counts its board from 1 again.
        this.board = null;
        this.takesDiceResults = message.diceResults === true;
        this.options.onBoardOffer?.(message.available, message.diceResults === true ? { rules: message.diceRules ?? null } : undefined);
        break;
      case 'board-extras':
        this.boardPart(message.seq, message.part, message.parts, message.extras);
        break;
      case 'board-camera':
        this.options.onBoardCamera?.(message.camera);
        break;
      case 'cutscene':
        if (message.cutscene === null) this.endCutscene();
        else {
          this.cutsceneOn = true;
          this.options.onCutscene?.(message.cutscene);
        }
        break;
      case 'cutscene-scene':
        this.options.onCutsceneScene?.(message.runId, message.key, message.scene);
        break;
      case 'cutscene-extras': {
        const whole = this.cutsceneExtras.part(message.runId, message.key, message.seq, message.part, message.parts, message.extras);
        if (whole) this.options.onCutsceneExtras?.(message.runId, message.key, whole);
        break;
      }
      case 'music':
        this.options.onMusic?.(message.playing);
        break;
      case 'cutscene-camera':
        this.options.onCutsceneCamera?.(message.runId, { eye: message.eye, target: message.target });
        break;
      case 'laser':
        // Only the GM's relays carry `from`.
        if (message.from !== undefined) {
          this.options.onLaser?.({
            from: message.from, sceneId: message.sceneId, points: message.points, lifted: message.lifted,
            ...(message.dt ? { dt: message.dt } : {}), ...(message.color ? { color: message.color } : {}), ...(message.size !== undefined ? { size: message.size } : {}),
          });
        }
        break;
      default:
        break;
    }
  }

  /** Tells the GM where this phone's camera is in augmented reality over the scene the player has (null: not tracking); false when it cannot go. */
  sendArView(pose: ArPose | null): boolean {
    const scene = this.inbox.scene;
    if (this.finished || this.state.status !== 'admitted' || !this.link || !scene) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'ar-view', sceneId: scene.sceneId, pose }));
    return true;
  }

  /** Sends the GM this phone's survey of the table's marker sheets, for the scene the player has; false when it cannot go. */
  sendArSurvey(survey: ArSurvey): boolean {
    const scene = this.inbox.scene;
    if (this.finished || this.state.status !== 'admitted' || !this.link || !scene) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'ar-survey', sceneId: scene.sceneId, survey }));
    return true;
  }

  /** Asks the GM to send (or stop sending) the board extras of this player's scene; false while not admitted. */
  sendBoardRequest(on: boolean): boolean {
    if (this.finished || this.state.status !== 'admitted' || !this.link) return false;
    this.link.send('control', encodeControl({ v: 1, type: 'board-request', on }));
    return true;
  }

  /** The parts of the newest board seen; an older seq's parts are dropped. */
  private board: { seq: number; parts: Array<BoardExtras | null | undefined> } | null = null;

  private boardPart(seq: number, part: number, parts: number, extras: BoardExtras | null): void {
    if (this.board && seq < this.board.seq) return;
    if (!this.board || seq > this.board.seq) this.board = { seq, parts: new Array<BoardExtras | null | undefined>(parts).fill(undefined) };
    if (this.board.parts.length !== parts || part >= parts) return;
    this.board.parts[part] = extras;
    if (this.board.parts.some((entry) => entry === undefined)) return;
    const [first, ...rest] = this.board.parts as Array<BoardExtras | null>;
    const whole = first ? mergeBoardExtras(first, rest.filter((next): next is BoardExtras => next !== null)) : null;
    this.options.onBoardExtras?.(whole);
  }

  /** The link closed or could not be made: retry if we were in, else stop. */
  private dropped(reason: 'unreachable' | 'not-open' | typeof SAME_NETWORK = 'unreachable'): void {
    if (this.finished) return;
    if (!this.wasAdmitted) {
      this.finish('lost', reason);
      return;
    }
    if (this.attempt === 0) this.droppedAt = Date.now();
    if (Date.now() - this.droppedAt >= RECONNECT_GIVE_UP_MS) {
      this.finish('lost', 'connection-lost');
      return;
    }
    const delay = RECONNECT_DELAYS_MS[Math.min(this.attempt, RECONNECT_DELAYS_MS.length - 1)]!;
    this.attempt++;
    this.update({ status: 'connecting' });
    this.retryTimer = window.setTimeout(() => void this.connect(), delay);
  }

  private finish(status: 'denied' | 'lost', reason: string): void {
    this.finished = true;
    this.endWatch();
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.inbox.dispose();
    this.marks.dispose();
    this.endCutscene();
    this.leaveAssets();
    this.setControlled([]);
    this.update({ status, reason });
  }

  private leaveAssets(): void {
    if (!this.assetLink) return;
    this.assetLink = null;
    this.options.assets?.disconnected();
    this.options.share?.disconnected();
  }

  /** Keeps the GM's list; an empty list after an empty one tells nobody. */
  private setControlled(tokenIds: readonly string[]): void {
    if (tokenIds.length === 0 && this.controlled.length === 0) return;
    this.controlled = tokenIds;
    this.options.onControl?.(tokenIds);
  }

  private update(partial: Partial<PlayerSessionState>): void {
    this.state = { ...this.state, ...partial };
    this.options.onChange(this.state);
  }
}

/** A spell change as `map-spell` carries it. */
function spellParts(change: SpellChange): { add: MapSpell['spell']; request?: string; rules?: SpellRules; name?: string; about?: SpellAbout } | { remove: string } | { clear: true } | { decline: string } {
  if ('add' in change) {
    return {
      add: change.add, ...(change.request !== undefined ? { request: change.request } : {}), ...(change.rules !== undefined && isSpellRules(change.rules) ? { rules: change.rules } : {}),
      ...(isCastName(change.name) ? { name: change.name } : {}), ...(change.about !== undefined && isSpellAbout(change.about) ? { about: change.about } : {}),
    };
  }
  if ('remove' in change) return { remove: change.remove };
  if ('decline' in change) return { decline: change.decline };
  return { clear: true };
}
