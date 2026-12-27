/**
 * The death moves heroes make from their sheets (`cardDeath.ts`): offered while every Hit Point of a hero is marked,
 * picked by their player, rolled here, and shown to the whole table (`Stage.tellFate`). A roll of theirs brings nobody
 * Hope or Fear. What it clears or leaves behind is the players' to work out and to mark. A move stands until the hero
 * has a Hit Point again, however that came about; then the next last Hit Point asks anew. Held for the session.
 */
import { atDeathsDoor } from '../../../../packages/atlas-host/src/sheets/cardDeath';
import { deathMoveName, type CardDeath, type DeathPlay } from '../../../../packages/atlas-host/src/sheets/deathMoves';
import type { CardState, PlayRefusal } from '../../../../packages/atlas-host/src/sheets/cardPlay';
import type { SessionPlayer } from '../GmSession';
import type { FateTold } from '../stage';
import type { PlayerRollExtras, PlayerRolls } from './DiceHost';
import type { PlayedToken } from './SheetPlays';

export interface SheetDeathsOptions {
  stateOf(token: PlayedToken): CardState;
  roll(player: SessionPlayer, formula: string, extras: PlayerRollExtras): number | null;
  rolls: Pick<PlayerRolls, 'lastCheck'> | null;
  /** Shows the move to everyone. */
  tell(fate: FateTold): void;
  say(player: SessionPlayer, text: string, token: PlayedToken): void;
}

export class SheetDeaths {
  private readonly made = new Map<string, CardDeath>();

  constructor(private readonly options: SheetDeathsOptions) {}

  forget(): void {
    this.made.clear();
  }

  /** What stands on the hero's sheet: nothing while they have a Hit Point left. */
  deathOf({ hero, play }: PlayedToken, state: CardState): CardDeath | undefined {
    if (atDeathsDoor(play, state)) return { ...this.made.get(hero) };
    this.made.delete(hero);
    return undefined;
  }

  apply(player: SessionPlayer, token: PlayedToken, { do: move }: DeathPlay): PlayRefusal | null {
    const { options } = this;
    const death = this.deathOf(token, options.stateOf(token));
    // A move that was made stands.
    if (!death || death.move) return { reason: 'no' };
    const { hero, tokenId, shown } = token;
    const name = deathMoveName(move);
    const told = { path: shown?.path ?? null, name: shown?.name || player.name, ring: shown?.ring ?? null, move };
    const extras = { abilityName: name, reaction: true as const, from: { tokenId, reaction: true as const } };
    const make = (dice: { hope?: number; fear?: number }): null => {
      this.made.set(hero, { move, ...dice });
      options.tell({ ...told, ...dice });
      return null;
    };
    if (move === 'blaze') {
      options.say(player, `${player.name}: ${name}`, token);
      return make({});
    }
    if (move === 'avoid') {
      const hope = options.roll(player, '1d12', { ...extras, plain: true });
      return hope === null ? { reason: 'busy' } : make({ hope });
    }
    const before = options.rolls?.lastCheck(player)?.id;
    if (options.roll(player, '2d12', extras) === null) return { reason: 'busy' };
    const check = options.rolls?.lastCheck(player);
    // Dice without Hope and Fear decide nothing here: the roll stands in the log for the table to read.
    return !check || check.id === before ? { reason: 'no' } : make({ hope: check.hope, fear: check.fear });
  }
}
