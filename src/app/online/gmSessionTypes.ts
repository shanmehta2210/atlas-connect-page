/** The GM session's limits, and what its handlers and its owner see. */
import type { ControlMessage, DeviceProof, TableProof } from './protocol';
import type { LinkWay } from './transport/types';

export const SESSION_LIMITS = {
  joinTimeoutMs: 10_000,
  requestTimeoutMs: 120_000,
  pingIntervalMs: 5_000,
  pingTimeoutMs: 15_000,
  maxPlayers: 12,
  maxPendingRequests: 12,
  maxInvalidMessages: 3,
  /** What may wait on a player's control channel before bytes that may be lost are: some three seconds of music. */
  maxWaitingBytes: 40_000,
  /** A page sends a handful of messages while it waits to be let in. */
  maxEarlyMessages: 200,
  /** How long a returning person's identity check may take before the join is denied. */
  reissueTimeoutMs: 10_000,
} as const;

export type PlayerStatus = 'pending' | 'admitted' | 'gone';

export interface SessionPlayer {
  playerId: string;
  name: string;
  status: PlayerStatus;
  /** Set for a player who joined from Atlas in Obsidian; absent for the web page. */
  client?: 'obsidian';
  /** The person the GM admitted them as (Obsidian players with a verified device); absent otherwise. */
  personId?: string;
  /**
   * Set on a waiting player whose name a player in the session already uses, joined from another client (another
   * browser, device or Obsidian): whether that player is connected now. Allowing a disconnected one's name gives
   * the new client their place (tokens, scene); a connected one is left as is.
   */
  sameNameAs?: 'connected' | 'disconnected';
  /** Set on a waiting player whose browser is in the session under this other name already. */
  knownAs?: string;
  /** Not a player: the GM's own look at what players see (`GmSession.watch`). It gets what a player gets, and may do nothing. */
  watcher?: true;
  /** The player a watcher looks as: their scene, their tokens, their sheets. Without it, as a player without a hero. */
  as?: string;
}

/** The players themselves, without the GM's own looks. */
export const playersOnly = (players: readonly SessionPlayer[]): SessionPlayer[] => players.filter((player) => player.watcher !== true);

/** Which player each of the GM's looks looks as, by the look's id. */
export const eyesOf = (players: readonly SessionPlayer[]): ReadonlyMap<string, string> => new Map(players.flatMap((player) => (player.watcher && player.as !== undefined ? [[player.playerId, player.as] as const] : [])));

/** How a connected player is reached, and how long a message and its answer take. */
export interface PlayerLine {
  way: LinkWay | null;
  /** In milliseconds; null before the first answer. */
  delay: number | null;
}

/** Who the GM admits a player as: the person id, and the table proof that tells the player. */
export interface Admission {
  personId: string;
  table: TableProof;
}

export interface SessionHandler {
  onAdmitted?(player: SessionPlayer): void;
  onMessage?(player: SessionPlayer, message: ControlMessage): void;
  /** Anything an admitted player sends on the assets channel, undecoded. */
  onAssetData?(player: SessionPlayer, data: unknown): void;
  onGone?(player: SessionPlayer): void;
}

export interface GmSessionOptions {
  title: string;
  /** A new player is waiting; answer with `allow` or `deny`. `device` is the Obsidian player's device proof, unchecked. */
  onJoinRequest(player: SessionPlayer, device: DeviceProof | null): void;
  /**
   * A player the GM admitted with a person id joins again with a device proof for a new join (new nonce):
   * the admission to give them (the device checked, the table proof signed for the new nonce), or null to deny.
   */
  reissue?(player: SessionPlayer, device: DeviceProof): Promise<Admission | null>;
  /** A request is no longer open: answered, expired, withdrawn or the session stopped. */
  onRequestClosed(playerId: string): void;
  onPlayersChanged(players: SessionPlayer[]): void;
}
