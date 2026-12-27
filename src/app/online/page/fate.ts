/** What a hero's death move comes to, and the words for it on everybody's screen. Pure; shared with the web page. */
import type { PlayerFate } from '../scene/sceneTypes';

export type FateOutcome = 'glory' | 'falls' | 'stays' | 'dies' | 'critical';

export function outcomeOf({ move, hope = 0, fear = 0 }: Pick<PlayerFate, 'move' | 'hope' | 'fear'>): FateOutcome {
  if (move === 'blaze') return 'glory';
  if (move === 'avoid') return 'falls';
  return hope === fear ? 'critical' : hope > fear ? 'stays' : 'dies';
}

export function fateText(fate: Pick<PlayerFate, 'move' | 'hope' | 'fear' | 'scar' | 'name'>): { title: string; says: string } {
  const who = fate.name || 'A hero';
  switch (outcomeOf(fate)) {
    case 'glory': return { title: `${who}: a Blaze of Glory`, says: 'One last act, and nothing can stop it.' };
    case 'falls': return {
      title: `${who} falls`,
      says: `Alive, but unconscious.${fate.scar === true ? ' This will leave a scar.' : fate.scar === false ? ' No scar remains.' : ''}`,
    };
    case 'critical': return { title: `${who} risks it all`, says: `A critical success. ${who} stands up as if nothing had touched them.` };
    case 'stays': return { title: `${who} risks it all`, says: `Hope is higher. ${who} is still standing.` };
    case 'dies': return { title: `${who} risks it all`, says: `Fear is higher. This is where ${who}’s story ends.` };
  }
}
