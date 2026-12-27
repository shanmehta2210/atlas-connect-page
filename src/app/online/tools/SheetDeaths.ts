/**
 * The death moves heroes make from their sheets (`cardDeath.ts`): offered while every Hit Point of a hero is marked,
 * picked by their player, rolled here, and shown to the whole table (`Stage.tellFate`). A roll of theirs brings nobody
 * Hope or Fear. What came of a move is kept until the hero has a Hit Point again, however that came about: an ally, a
 * rest, or the GM putting a slip right; then the next last Hit Point asks anew. Held for the session.
 */
import { atDeathsDoor, clearedMarks, markedOf, onlyWay } from '../../../../packages/atlas-host/src/sheets/cardDeath';
import { deathMoveName, type CardDeath, type DeathMove, type DeathPlay } from '../../../../packages/atlas-host/src/sheets/deathMoves';
import type { CardState, PlayRefusal } from '../../../../packages/atlas-host/src/sheets/cardPlay';
import type { SessionPlayer } from '../GmSession';
import type { FateTold } from '../stage';
import type { PlayerRollExtras, PlayerRolls } from './DiceHost';
import type { PlayedToken } from './SheetPlays';

export interface SheetDeathsOptions {
  stateOf(token: PlayedToken): CardState;
  /** Writes values of the token's tracks; false where the GM's Atlas does not hold it. */
  keep(token: PlayedToken, marks: Record<string, number>): boolean;
  canKeep(token: PlayedToken, marks: Record<string, number>): boolean;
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

  apply(player: SessionPlayer, token: PlayedToken, asked: DeathPlay): PlayRefusal | null {
    const state = this.options.stateOf(token);
    const death = this.deathOf(token, state);
    if (!death) return { reason: 'no' };
    if (asked.do === 'clear') return this.divide(token, state, death, asked);
    // A move that was made stands.
    if (death.move) return { reason: 'no' };
    return this.make(player, token, state, asked.do);
  }

  private divide(token: PlayedToken, state: CardState, death: CardDeath, { hp, stress }: { hp: number; stress: number }): PlayRefusal | null {
    const marked = markedOf(token.play, state);
    if (!death.left || hp + stress === 0 || hp + stress > death.left || hp > marked.hp || stress > marked.stress) return { reason: 'no' };
    if (!this.options.keep(token, clearedMarks(token.play, state, { hp, stress }))) return { reason: 'not-held' };
    const { left: _left, ...rest } = death;
    this.made.set(token.hero, rest);
    return null;
  }

  private make(player: SessionPlayer, token: PlayedToken, state: CardState, move: DeathMove): PlayRefusal | null {
    const { options } = this;
    const { hero, play, tokenId } = token;
    const name = deathMoveName(move);
    const shown = { path: token.shown?.path ?? null, name: token.shown?.name || player.name, ring: token.shown?.ring ?? null, move };
    const extras = { abilityName: name, reaction: true as const, from: { tokenId, reaction: true as const } };
    if (move === 'blaze') {
      this.made.set(hero, { move });
      options.tell(shown);
      options.say(player, `${player.name}: ${name}. One last action, which critically succeeds.`, token);
      return null;
    }
    if (move === 'avoid') {
      const hope = options.roll(player, '1d12', { ...extras, plain: true });
      if (hope === null) return { reason: 'busy' };
      const scar = play.level === undefined ? undefined : hope <= play.level;
      const came = { hope, ...(scar === undefined ? {} : { scar }) };
      this.made.set(hero, { move, ...came });
      options.tell({ ...shown, ...came });
      options.say(player, `${player.name}: ${name}. Unconscious, ${scar === undefined ? `Hope Die ${hope}: a scar at level ${hope} or higher` : scar ? 'with a scar: cross out a Hope slot' : 'without a scar'}.`, token);
      return null;
    }
    // Whether the GM's map can take what it may clear is known before anything is rolled.
    if (!options.canKeep(token, clearedMarks(play, state, { hp: 1, stress: 0 }))) return { reason: 'not-held' };
    const before = options.rolls?.lastCheck(player)?.id;
    if (options.roll(player, '2d12', extras) === null) return { reason: 'busy' };
    const check = options.rolls?.lastCheck(player);
    // Dice without Hope and Fear decide nothing here: the roll stands in the log for the table to read.
    if (!check || check.id === before) return { reason: 'no' };
    const { hope, fear } = check;
    options.tell({ ...shown, hope, fear });
    const said = (text: string): void => options.say(player, `${player.name}: ${name}. Hope ${hope}, Fear ${fear}: ${text}`, token);
    this.made.set(hero, { move, hope, fear, ...(hope > fear ? { left: hope } : {}) });
    if (hope < fear) {
      said('their hero’s story ends here.');
      return null;
    }
    const all = hope === fear ? markedOf(play, state) : onlyWay(play, state, hope);
    said(hope === fear ? 'a critical success, everything is cleared.' : `they stay up and clear ${hope}.`);
    if (!all) return null;
    this.made.set(hero, { move, hope, fear });
    return options.keep(token, clearedMarks(play, state, all)) ? null : { reason: 'not-held' };
  }
}
