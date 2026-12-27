/** What a hero's death move comes to, and the few words on everybody's screen: the dice say the rest. Pure; shared with the web page. */
import { deathMoveName } from '../../../../packages/atlas-host/src/sheets/deathMoves';
import type { PlayerFate } from '../scene/sceneTypes';

export type FateOutcome = 'glory' | 'falls' | 'stays' | 'dies' | 'critical';

export function outcomeOf({ move, hope = 0, fear = 0 }: Pick<PlayerFate, 'move' | 'hope' | 'fear'>): FateOutcome {
  if (move === 'blaze') return 'glory';
  if (move === 'avoid') return 'falls';
  return hope === fear ? 'critical' : hope > fear ? 'stays' : 'dies';
}

const SAYS: Readonly<Record<FateOutcome, string>> = { glory: deathMoveName('blaze'), falls: '', critical: 'Critical Success', stays: 'Hope', dies: 'Fear' };

/** What stands there once the dice lie; nothing for a Hope Die alone. */
export const fateSays = (fate: Pick<PlayerFate, 'move' | 'hope' | 'fear'>): string => SAYS[outcomeOf(fate)];
