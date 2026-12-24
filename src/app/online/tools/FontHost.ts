/** Sends a player's page the font it asks for (`font-request` → `font`), as far as the GM's own style sheets hold it (`textFonts.ts`). */
import type { SessionHandler, SessionPlayer } from '../GmSession';
import type { ControlMessage } from '../protocol';
import { RateLimit } from '../rateLimit';
import type { SceneSession } from '../scene/sceneContracts';
import { TEXT_FONT_LIMITS, type FontFaceFile } from './textFonts';

export interface FontHostOptions {
  session: SceneSession;
  /** The faces of a font the GM's window has as files; none for one it only knows by name. */
  faces(family: string): readonly FontFaceFile[];
  now?: () => number;
}

export class FontHost implements SessionHandler {
  private stopSession: (() => void) | null = null;
  private readonly limit = new RateLimit(TEXT_FONT_LIMITS.requests, TEXT_FONT_LIMITS.requestsWindowMs);

  constructor(private readonly options: FontHostOptions) {}

  start(): void {
    this.stopSession ??= this.options.session.use(this);
  }

  stop(): void {
    this.stopSession?.();
    this.stopSession = null;
  }

  playersChanged(players: readonly SessionPlayer[]): void {
    this.limit.retain(new Set(players.map((player) => player.playerId)));
  }

  onMessage(player: SessionPlayer, message: ControlMessage): void {
    if (message.type !== 'font-request' || !this.limit.allow(player.playerId, this.options.now?.() ?? Date.now())) return;
    const faces = this.options.faces(message.family).filter((face) => face.data.length <= TEXT_FONT_LIMITS.data);
    for (const face of faces.slice(0, TEXT_FONT_LIMITS.faces)) this.options.session.send(player.playerId, { v: 1, type: 'font', ...face });
  }
}
