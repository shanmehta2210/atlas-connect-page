/**
 * The GM's counters, progress clocks and timers as players read them: what each says and what it is out of. A counter
 * named Fear is Daggerheart's: a GM holds twelve at most, whatever Atlas's own counter would let them. Shared with the
 * GM's side, which raises it (`stockFear.ts`). Pure.
 */
import { formatTimerTime } from '../../utils/timerWidget';
import type { PlayerWidget } from '../scene/sceneTypes';

/** As much Fear as a GM can hold, where the counter has no lower end of its own. */
export const MOST_FEAR = 12;

export const isFearCounter = (widget: { type?: unknown; label?: unknown }): boolean =>
  widget.type === 'counter' && typeof widget.label === 'string' && widget.label.trim().toLowerCase() === 'fear';

type Counted = Pick<PlayerWidget, 'type' | 'label' | 'value' | 'most'>;

/** What a widget's count is out of; undefined for one without an end. */
export const mostOf = (widget: Counted): number | undefined => widget.most ?? (isFearCounter(widget) ? MOST_FEAR : undefined);

export const nameOf = (widget: Counted): string => widget.label.trim() || { counter: 'Counter', clock: 'Clock', timer: 'Timer' }[widget.type];

/** What it shows beside its name: "5 / 12", "3", "4:32". */
export function countText(widget: Counted): string {
  if (widget.type === 'timer') return formatTimerTime(widget.value);
  const most = mostOf(widget);
  return most === undefined ? String(widget.value) : `${widget.value} / ${most}`;
}
