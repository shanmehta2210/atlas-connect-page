import { admit, joinSession, type AdmissionHost } from './gmSessionAdmission';
import { cancelReissue, playerView, presenceOf, sameName, setClient, type Entry, type LinkState } from './gmSessionEntries';
import { SESSION_LIMITS, type Admission, type GmSessionOptions, type PlayerLine, type PlayerStatus, type SessionHandler, type SessionPlayer } from './gmSessionTypes';
import { randomId } from './ids';
import { decodeControl, encodeControl, PLAYER_MESSAGE_TYPES, WATCHER_MESSAGE_TYPES, type ControlMessage, type DenyReason, type DeviceProof } from './protocol';
import { channelPort } from './transport/channelPort';
import type { ChannelPort, HostTransport, PeerLink, Unsubscribe } from './transport/types';

export { SESSION_LIMITS } from './gmSessionTypes';
export type { Admission, GmSessionOptions, PlayerStatus, SessionHandler, SessionPlayer } from './gmSessionTypes';

/**
 * The GM's side of an online session: who may join, who is here, and a hook
 * for later pieces to send and receive game messages. It never learns about maps.
 */
export class GmSession {
  private readonly entries = new Map<string, Entry>();
  /** The GM's own looks (`watch`), apart from the players: nobody is asked about them, told of them or loses a place to them. */
  private readonly watchers = new Map<string, Entry>();
  private readonly links = new Map<PeerLink, LinkState>();
  private readonly handlers = new Set<SessionHandler>();
  private pingTimer: number | null = null;
  private stopTransport: Unsubscribe | null = null;
  private stopped = false;

  /** What the admission paths (`gmSessionAdmission.ts`) use of this session. */
  private readonly host: AdmissionHost;

  constructor(private readonly transport: HostTransport, private readonly options: GmSessionOptions) {
    this.host = {
      options, entries: this.entries, links: this.links, handlers: this.handlers,
      isStopped: () => this.stopped,
      refuse: (link, reason) => this.refuse(link, reason),
      countStatus: (status) => this.countStatus(status),
      changed: () => this.changed(),
      broadcastPresence: () => this.broadcastPresence(),
      deny: (playerId) => this.deny(playerId),
    };
  }

  start(): void {
    if (this.stopped || this.stopTransport) return;
    this.stopTransport = this.transport.onConnection((link) => this.accept(link));
    this.pingTimer = window.setInterval(() => this.pingAll(), SESSION_LIMITS.pingIntervalMs);
  }

  use(handler: SessionHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  /** The players in their order, and after them the GM's own looks (`watcher`). */
  getPlayers(): SessionPlayer[] {
    return [...[...this.entries.values()].map((entry) => playerView(this.entries, entry)), ...[...this.watchers.values()].map((entry) => ({ ...entry.player }))];
  }

  /**
   * The GM looks at what players see, over a link of Connect's own: let in at once, and shown what a player without a
   * hero sees, or what the player `as` does. It may only look (`WATCHER_MESSAGE_TYPES`).
   */
  watch(link: PeerLink, as: string | null = null): void {
    this.accept(link);
    const state = this.links.get(link);
    if (state) state.watch = { as };
  }

  /** How each connected player is reached. */
  lines(): Record<string, PlayerLine> {
    return Object.fromEntries([...this.entries.values()].filter((entry) => entry.player.status === 'admitted' && entry.link)
      .map((entry) => [entry.player.playerId, { way: entry.link?.way ?? null, delay: entry.delay ?? null }]));
  }

  /** Admits a waiting player; `admission` gives them a person id and tells them with the table proof. */
  allow(playerId: string, admission?: Admission): void {
    const waiting = this.entries.get(playerId);
    if (this.stopped || !waiting || waiting.player.status !== 'pending' || !waiting.link) return;
    this.closeRequest(waiting);
    if (this.countStatus('admitted') >= SESSION_LIMITS.maxPlayers) {
      this.entries.delete(playerId);
      this.refuse(this.release(waiting), 'full');
      this.changed();
      return;
    }
    // The place of the disconnected player of that name; without one, the browser's own from before it was called so.
    const earlier = (waiting.earlier ? this.entries.get(waiting.earlier) : undefined) ?? (waiting.own ? this.entries.get(waiting.own) : undefined);
    const entry = earlier?.player.status === 'gone' ? this.takeOverEarlier(waiting, earlier) : waiting;
    if (admission) {
      entry.player.personId = admission.personId;
      entry.table = admission.table;
    }
    admit(this.host, entry);
  }

  /** The person an admitted or gone player was admitted as; null for web players and unknown ids. */
  personOf(playerId: string): string | null {
    return this.entries.get(playerId)?.player.personId ?? null;
  }

  /** The device proof of a player's latest join, which a takeover may have refreshed; null for web players and unknown ids. */
  deviceOf(playerId: string): DeviceProof | null {
    return this.entries.get(playerId)?.device ?? null;
  }

  deny(playerId: string): void {
    const entry = this.entries.get(playerId);
    if (!entry || entry.player.status !== 'pending') return;
    this.closeRequest(entry);
    this.entries.delete(playerId);
    this.refuse(this.release(entry), 'denied');
    this.changed();
  }

  /** Removes a player; they will have to be approved again. */
  kick(playerId: string): void {
    const entry = this.entries.get(playerId);
    if (!entry) return;
    this.closeRequest(entry);
    this.entries.delete(playerId);
    this.refuse(this.release(entry), 'kicked');
    this.changed();
    this.broadcastPresence();
  }

  send(playerId: string, message: ControlMessage): void {
    const entry = this.anyone(playerId);
    if (entry?.player.status === 'admitted') entry.link?.send('control', encodeControl(message));
  }

  /**
   * Bytes on the control channel, for what may be lost (the music): a player whose line is behind gets none, so what the
   * game says never waits for it.
   */
  sendBytes(playerId: string, bytes: ArrayBuffer): void {
    const entry = this.anyone(playerId);
    if (entry?.player.status !== 'admitted' || !entry.link || entry.link.bufferedAmount('control') > SESSION_LIMITS.maxWaitingBytes) return;
    entry.link.send('control', bytes);
  }

  /** An admitted player's assets channel on their current link, for the image server; null for anyone else. */
  assetChannel(playerId: string): ChannelPort | null {
    const entry = this.anyone(playerId);
    return entry?.player.status === 'admitted' && entry.link ? channelPort(entry.link, 'assets') : null;
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.pingTimer) window.clearInterval(this.pingTimer);
    this.stopTransport?.();
    for (const entry of this.entries.values()) this.closeRequest(entry);
    this.links.forEach(cancelReissue);
    for (const link of [...this.links.keys()]) {
      link.send('control', encodeControl({ v: 1, type: 'bye', reason: 'ended' }));
      link.close();
    }
    this.entries.clear();
    this.watchers.clear();
    this.transport.close();
    this.changed();
  }

  // ── Connections ───────────────────────────────────────────

  private accept(link: PeerLink): void {
    if (this.stopped) {
      link.close();
      return;
    }
    const state: LinkState = { entry: null, invalid: 0, warned: false, joinTimer: null, joining: false, reissueTimer: null, unsubscribe: [] };
    state.joinTimer = window.setTimeout(() => link.close(), SESSION_LIMITS.joinTimeoutMs);
    state.unsubscribe.push(
      link.onMessage((channel, data) => { if (channel === 'control') this.receive(link, state, data); else this.receiveAsset(link, state, data); }),
      link.onClose(() => this.linkClosed(link, state)),
    );
    this.links.set(link, state);
  }

  private receive(link: PeerLink, state: LinkState, data: unknown): void {
    if (state.entry?.player.status !== 'admitted') {
      state.early = (state.early ?? 0) + 1;
      if (state.early > SESSION_LIMITS.maxEarlyMessages) {
        link.close();
        return;
      }
    }
    const decoded = decodeControl(data);
    if (decoded.kind === 'ignored') return;
    if (decoded.kind === 'version') {
      this.logRejected(state, 'protocol version mismatch');
      this.refuse(link, 'version');
      return;
    }
    if (decoded.kind === 'invalid' || (!state.entry && decoded.message.type !== 'join')) {
      this.logRejected(state, decoded.kind === 'invalid' ? decoded.reason : `${decoded.message.type} before join`);
      if (++state.invalid >= SESSION_LIMITS.maxInvalidMessages) link.close();
      return;
    }
    const message = decoded.message;
    if (message.type === 'join') {
      if (!state.entry && state.watch) this.startWatching(link, state, state.watch.as);
      else if (!state.entry && !state.joining) joinSession(this.host, link, state, message);
      return;
    }
    const entry = state.entry;
    if (!entry || entry.player.status !== 'admitted') return;
    if (message.type === 'pong') {
      entry.lastPong = Date.now();
      if (message.t === entry.pinged) entry.delay = Math.max(0, entry.lastPong - message.t);
    }
    else if (message.type === 'ping') link.send('control', encodeControl({ v: 1, type: 'pong', t: message.t }));
    else if (message.type === 'bye') link.close();
    else if ((entry.player.watcher ? WATCHER_MESSAGE_TYPES : PLAYER_MESSAGE_TYPES).has(message.type)) for (const handler of this.handlers) handler.onMessage?.({ ...entry.player }, message);
  }

  /** Assets-channel data counts only from an admitted player's current link; handlers decode it. */
  private receiveAsset(link: PeerLink, state: LinkState, data: unknown): void {
    const entry = state.entry;
    if (!entry || entry.link !== link || entry.player.status !== 'admitted') return;
    for (const handler of this.handlers) handler.onAssetData?.({ ...entry.player }, data);
  }

  private linkClosed(link: PeerLink, state: LinkState): void {
    if (state.joinTimer) window.clearTimeout(state.joinTimer);
    cancelReissue(state);
    state.unsubscribe.forEach((unsubscribe) => unsubscribe());
    this.links.delete(link);
    const entry = state.entry;
    if (!entry || entry.link !== link || this.stopped) return;
    entry.link = null;
    if (entry.player.watcher) {
      this.watchers.delete(entry.player.playerId);
      this.changed();
      for (const handler of this.handlers) handler.onGone?.({ ...entry.player });
      return;
    }
    if (entry.player.status === 'pending') {
      this.closeRequest(entry);
      this.entries.delete(entry.player.playerId);
      this.changed();
      return;
    }
    entry.player.status = 'gone';
    this.changed();
    this.broadcastPresence();
    for (const handler of this.handlers) handler.onGone?.({ ...entry.player });
  }

  // ── Helpers ───────────────────────────────────────────────

  /** A player or one of the GM's own looks. */
  private anyone(playerId: string): Entry | undefined { return this.entries.get(playerId) ?? this.watchers.get(playerId); }

  private startWatching(link: PeerLink, state: LinkState, as: string | null): void {
    if (state.joinTimer) window.clearTimeout(state.joinTimer);
    state.joinTimer = null;
    const player: SessionPlayer = { playerId: randomId(), name: 'GM', status: 'admitted', watcher: true, ...(as !== null && this.entries.has(as) ? { as } : {}) };
    const entry: Entry = { player, playerKey: '', link, lastPong: Date.now(), requestTimer: null, device: null, table: null, earlier: null, own: null };
    state.entry = entry;
    this.watchers.set(player.playerId, entry);
    link.send('control', encodeControl({ v: 1, type: 'admitted', playerId: player.playerId, session: { title: this.options.title } }));
    this.changed();
    link.send('control', encodeControl({ v: 1, type: 'presence', players: presenceOf(this.entries.values()) }));
    for (const handler of this.handlers) handler.onAdmitted?.({ ...player });
  }

  private pingAll(): void {
    const now = Date.now();
    for (const entry of [...this.entries.values(), ...this.watchers.values()]) {
      if (entry.player.status !== 'admitted' || !entry.link) continue;
      if (now - entry.lastPong > SESSION_LIMITS.pingTimeoutMs) entry.link.close();
      else {
        entry.pinged = now;
        entry.link.send('control', encodeControl({ v: 1, type: 'ping', t: now }));
      }
    }
  }

  private broadcastPresence(): void {
    const players = presenceOf(this.entries.values());
    const message = encodeControl({ v: 1, type: 'presence', players });
    for (const entry of [...this.entries.values(), ...this.watchers.values()]) {
      if (entry.player.status === 'admitted') entry.link?.send('control', message);
    }
  }

  /**
   * The GM let a client in under the name of a disconnected player, or a browser that was one under another name: it
   * takes that player's place (their id, so their tokens and scene) instead of being listed beside them, and other disconnected players of that name go.
   * Nothing of the old client's identity carries over: the admission, if any, gives the new one.
   */
  private takeOverEarlier(waiting: Entry, earlier: Entry): Entry {
    this.entries.delete(waiting.player.playerId);
    const state = waiting.link ? this.links.get(waiting.link) : undefined;
    if (state) state.entry = earlier;
    earlier.link = waiting.link;
    earlier.playerKey = waiting.playerKey;
    earlier.device = waiting.device;
    earlier.table = null;
    earlier.player.name = waiting.player.name;
    setClient(earlier.player, waiting.player.client ?? 'web');
    delete earlier.player.personId;
    for (const other of [...this.entries.values()]) {
      if (other !== earlier && other.player.status === 'gone' && sameName(other.player.name, earlier.player.name)) this.entries.delete(other.player.playerId);
    }
    return earlier;
  }

  /** Detaches an entry from its connection so closing it is not seen as a drop. */
  private release(entry: Entry): PeerLink | null {
    const link = entry.link;
    const state = link ? this.links.get(link) : undefined;
    if (state) state.entry = null;
    entry.link = null;
    return link;
  }

  /** Once per connection, and never the message itself: it comes from a stranger. */
  private logRejected(state: LinkState, reason: string): void {
    if (state.warned) return;
    state.warned = true;
    console.warn(`[Atlas VTT Connect] Rejected a message from a player connection: ${reason}. Later ones from it are not logged.`);
  }

  private refuse(link: PeerLink | null, reason: DenyReason): void {
    if (!link) return;
    link.send('control', encodeControl({ v: 1, type: 'denied', reason }));
    link.close();
  }

  private closeRequest(entry: Entry): void {
    if (entry.requestTimer) window.clearTimeout(entry.requestTimer);
    if (entry.player.status === 'pending' && entry.requestTimer !== null) this.options.onRequestClosed(entry.player.playerId);
    entry.requestTimer = null;
  }

  private countStatus(status: PlayerStatus): number {
    return [...this.entries.values()].filter((entry) => entry.player.status === status).length;
  }

  private changed(): void {
    this.options.onPlayersChanged(this.getPlayers());
  }
}
