import { restName } from '../../../../packages/atlas-host/src/sheets/restMoves';
import type { AskRests } from '../tools/SheetRests';
import { showConfirmNotice } from './confirmNotice';

/** The question to the GM when players want to rest: one for all of them, with what a rest gives the GM. */
export const showRestNotice: AskRests = (asked, { allow, deny }) => {
  const kinds = new Set(asked.map(({ rest }) => rest));
  const none = asked.filter(({ noneLeft }) => noneLeft).map(({ player }) => player);
  return showConfirmNotice({
    text: (line) => {
      for (const { player, rest, moves } of asked) {
        const row = line.createDiv();
        row.createEl('strong', { text: `${player}: ${restName(rest)}` });
        row.createDiv({ cls: 'atlas-connect-request__mark', text: moves });
      }
      line.createDiv({ cls: 'atlas-connect-request__mark', text: `Your Fear: ${[...(kinds.has('short') ? ['1d4 for a short rest'] : []), ...(kinds.has('long') ? ['1d4 and one for each hero for a long rest'] : [])].join(', ')}.` });
    },
    warning: none.length > 0 ? `${none.join(', ')}: no short rests left, the next one is a long rest.` : null,
    answers: [{ label: 'Allow', cta: true, run: allow }, { label: 'Not now', run: deny }],
  });
};
