import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TableLog } from '../../../src/connect/stockUi/tableLog';

type Entry = { id: string; source?: { tokenName?: string; abilityName?: string; tokenId?: string } };

/** Atlas's map view with its Table log: rows as React draws them from the store. */
function atlasView(mapPath: string) {
  const containerEl = document.createElement('div');
  containerEl.innerHTML = '<div class="atlas-dice-roll-log__list"></div>';
  document.body.append(containerEl);
  const state = { mapPath, diceLog: [] as Entry[], addDiceLogEntry: (entry: Entry) => { state.diceLog = [entry, ...state.diceLog]; draw(); } };
  const draw = (): void => {
    containerEl.querySelector('.atlas-dice-roll-log__list')!.innerHTML = state.diceLog
      .map(({ id }) => `<div class="dice-log-entry" data-id="${id}"><div class="dice-log-entry__footer"></div></div>`).join('');
  };
  const card = (): void => { document.body.insertAdjacentHTML('beforeend', '<div class="atlas-portal-host"><div class="atlas-dice-roll"><div class="atlas-dice-roll__content"></div></div></div>'); };
  return { containerEl, atlasStore: { getState: () => state }, state, card, row: (id: string) => containerEl.querySelector<HTMLElement>(`[data-id="${id}"]`)! };
}

const frame = (): Promise<void> => new Promise((done) => { setTimeout(done, 40); });

describe("Connect's part in Atlas's table log", () => {
  let first: ReturnType<typeof atlasView>;
  let second: ReturnType<typeof atlasView>;
  const hidden = new Set<string>();
  const show = vi.fn((id: string) => hidden.delete(id));
  let log: TableLog;
  beforeEach(() => {
    first = atlasView('a.atlasmap');
    second = atlasView('b.atlasmap');
    const workspace = { on: () => ({}), offref: () => undefined, getLeavesOfType: () => [first, second].map((view) => ({ view })) };
    log = new TableLog({ workspace } as never, { isPrivate: (id) => hidden.has(id), show });
  });
  afterEach(() => {
    log.dispose();
    document.body.replaceChildren();
    hidden.clear();
    show.mockClear();
  });

  it('writes what a player did in the log of its map, or of the first where that map is not open, and marks the row', async () => {
    log.write({ name: 'Ana', text: 'Second Wind', tokenId: 'hero', mapPath: 'b.atlasmap' });
    log.write({ name: 'Ana', text: 'Away', mapPath: 'gone.atlasmap' });
    expect(second.state.diceLog).toMatchObject([{ rolls: [], source: { tokenName: 'Ana', abilityName: 'Second Wind', tokenId: 'hero' } }]);
    expect(first.state.diceLog).toMatchObject([{ source: { abilityName: 'Away' } }]);
    second.state.addDiceLogEntry({ id: 'roll' });
    await frame();
    expect(second.row('roll').hasAttribute('data-connect-note')).toBe(false);
    expect(second.row(second.state.diceLog[1]!.id).hasAttribute('data-connect-note')).toBe(true);
  });

  it('offers to show players a roll they were not shown, on its row and on the card it is thrown on, until they were', async () => {
    hidden.add('mine');
    first.state.addDiceLogEntry({ id: 'theirs' });
    first.state.addDiceLogEntry({ id: 'mine' });
    first.card();
    await frame();
    const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')];
    expect(first.row('theirs').querySelector('button')).toBeNull();
    expect(buttons()).toHaveLength(2);
    first.row('mine').querySelector('button')!.click();
    expect(show).toHaveBeenCalledWith('mine');
    await frame();
    expect(buttons()).toHaveLength(0);
  });

  it('takes its buttons off when Connect goes', async () => {
    hidden.add('mine');
    first.state.addDiceLogEntry({ id: 'mine' });
    await frame();
    expect(first.containerEl.querySelectorAll('button')).toHaveLength(1);
    log.dispose();
    expect(first.containerEl.querySelectorAll('button')).toHaveLength(0);
  });
});
