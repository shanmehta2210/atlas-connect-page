/**
 * Players open and close doors by tapping them. A `map-door` is a request: the GM's Atlas turns the door only where the
 * player was sent it (so never a secret one, or one out of their sight), a token they control stands by it, it is not
 * locked, and the GM's Atlas holds that map. What lies behind is then seen as after any change of the scene. A request
 * turned down is answered with the reason where the player can do something about it. A `GmSession` handler.
 */
import { computeTokenPixelSize } from '@atlas-vtt/shared/draw';
import type { StockDoors } from '../../../connect/stockDoors';
import type { TokenControl } from '../control/TokenControl';
import type { SessionHandler, SessionPlayer } from '../GmSession';
import type { ControlMessage } from '../protocol';
import { RateLimit } from '../rateLimit';
import { doorWall, type DoorWall } from '../scene/projectDoors';
import type { SceneSession } from '../scene/sceneSources';
import type { PlayerScene } from '../scene/sceneTypes';
import type { SlotProjection } from '../scene/slotViews';
import { distanceToLine, DOOR_REACH_CELLS, DOORS_PER_SECOND, type DoorRefusal } from './doors';

type DoorRequest = Extract<ControlMessage, { type: 'map-door' }>;

export interface DoorHostOptions {
  session: SceneSession;
  /** The scene each player has, and the one the GM's view shows: a door is opened only on the latter. */
  projection: Pick<SlotProjection, 'slotOf' | 'shownSnapshot'>;
  control: Pick<TokenControl, 'controls'>;
  /** Atlas's doors, turned in its own store; without it (an Atlas that has none) every request is refused. */
  doors: StockDoors | null;
  /** While a cutscene runs, players open no door. */
  cutscene?: { running(): boolean };
}

export class DoorHost implements SessionHandler {
  private readonly limit = new RateLimit(DOORS_PER_SECOND);
  private unuse: (() => void) | null = null;

  constructor(private readonly options: DoorHostOptions) {}

  start(): void {
    this.unuse ??= this.options.session.use(this);
  }

  stop(): void {
    this.unuse?.();
    this.unuse = null;
  }

  onMessage(player: SessionPlayer, message: ControlMessage): void {
    if (message.type !== 'map-door' || !this.limit.allow(player.playerId, Date.now())) return;
    const result = this.apply(player.playerId, message);
    if (result === 'done') return;
    this.options.session.send(player.playerId, {
      v: 1, type: 'door-refused', sceneId: message.sceneId, doorId: message.doorId, ...(result === 'no' ? {} : { reason: result }),
    });
  }

  playersChanged(players: readonly SessionPlayer[]): void {
    this.limit.retain(new Set(players.map((player) => player.playerId)));
  }

  private apply(playerId: string, request: DoorRequest): DoorRefusal | 'done' | 'no' {
    const { projection, doors } = this.options;
    if (!doors || this.options.cutscene?.running()) return 'no';
    const slot = projection.slotOf(playerId);
    const scene = slot?.lastSent;
    if (!slot || !scene || scene.sceneId !== request.sceneId) return 'no';
    if (!scene.doors?.some((door) => door.id === request.doorId)) return 'no';
    // Read right before the door is turned: the GM may have switched maps since the player's scene was sent.
    const snapshot = projection.shownSnapshot(slot.sceneId);
    if (!snapshot) return 'not-held';
    const door = doorWall(snapshot.objects, request.doorId);
    if (!door) return 'no';
    // Someone else was quicker: the door stands as this player wants it.
    if (door.open === request.open) return 'done';
    // Asked before the lock, so nobody learns from across the map which doors are locked.
    if (!this.standsBy(playerId, scene, door)) return 'far';
    return doors.set(slot.tab.viewId, slot.mapPath, request.doorId, request.open);
  }

  /** Whether a token the player controls, as they see it, stands within reach of the door. */
  private standsBy(playerId: string, scene: PlayerScene, door: DoorWall): boolean {
    const { cellSize } = scene.map;
    return Object.entries(scene.tokens).some(([tokenId, token]) => this.options.control.controls(playerId, tokenId)
      && distanceToLine(token, door.p1, door.p2) <= computeTokenPixelSize(cellSize, token.size) / 2 + DOOR_REACH_CELLS * cellSize);
  }
}
