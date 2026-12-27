import { afterEach, describe, expect, it, vi } from 'vitest';
import { TableLayout } from '../../../online-client/tableLayout.mts';

const layouts: TableLayout[] = [];
afterEach(() => { for (const layout of layouts.splice(0)) layout.dispose(); });

/** A table of `width` with a sheet and a log (beside it) at the left, a note that opens over the sheet, and a menu at the right. */
function setup(width: number) {
  document.body.innerHTML = '<section id="table"><aside id="sheet" hidden></aside><aside id="note" hidden></aside><aside id="log" hidden></aside><aside id="menu" hidden></aside></section>';
  const get = (id: string): HTMLElement => document.getElementById(id)!;
  const table = get('table');
  const size = { width };
  Object.defineProperty(table, 'clientWidth', { get: () => size.width });
  const box = (left: number, right: number): DOMRect => ({ left, right, width: right - left }) as DOMRect;
  table.getBoundingClientRect = () => box(0, size.width);
  get('sheet').getBoundingClientRect = () => box(0, 360);
  get('note').getBoundingClientRect = () => box(0, 360);
  get('log').getBoundingClientRect = () => (get('sheet').hidden ? box(0, 360) : box(360, 660));
  get('menu').getBoundingClientRect = () => box(size.width - 320, size.width);
  const changed = vi.fn();
  const close = (id: string) => () => { get(id).hidden = true; };
  const layout = new TableLayout(table, [
    { element: get('sheet'), at: 'left', close: close('sheet') }, { element: get('note'), at: 'left', over: get('sheet'), close: close('note') },
    { element: get('log'), at: 'left', close: close('log') }, { element: get('menu'), at: 'right', close: close('menu') },
  ], changed);
  layouts.push(layout);
  const open = async (id: string): Promise<string[]> => { get(id).hidden = false; await Promise.resolve(); return showing(); };
  const showing = (): string[] => ['sheet', 'note', 'log', 'menu'].filter((id) => !get(id).hidden);
  const room = (): string[] => ['--side', '--end', '--room'].map((name) => table.style.getPropertyValue(name));
  return { table, layout, size, changed, open, showing, room, get };
}

describe('where the side panels leave room', () => {
  it('keeps the sheet, the log and the menu open together on a laptop, and tells what is left between them', async () => {
    const { table, open, room, layout, changed, get } = setup(1366);
    expect(room()).toEqual(['0px', '0px', '1366px']);
    expect([table.classList.contains('is-wide'), table.classList.contains('has-panel'), layout.toolbarRoom]).toEqual([true, false, 886]);
    expect(await open('sheet')).toEqual(['sheet']);
    expect(room()).toEqual(['360px', '0px', '1006px']);
    await open('log');
    expect(await open('menu')).toEqual(['sheet', 'log', 'menu']);
    expect(room()).toEqual(['660px', '320px', '386px']);
    expect([table.classList.contains('is-wide'), table.classList.contains('has-panel'), layout.toolbarRoom]).toEqual([false, true, 386]);
    // Beside panels, not under one: the buttons stay with the toolbar.
    expect([layout.wide, layout.tabs]).toEqual([false, false]);
    changed.mockClear();
    get('menu').hidden = true;
    await Promise.resolve();
    expect(room()).toEqual(['660px', '0px', '706px']);
    expect(changed).toHaveBeenCalled();
  });

  it('closes the ones opened first where too little of the map would be left', async () => {
    const { open, room, size, layout, showing } = setup(1100);
    await open('sheet');
    await open('log');
    expect(await open('menu')).toEqual(['log', 'menu']);
    expect(room()).toEqual(['360px', '320px', '420px']);
    size.width = 900;
    layout.update();
    expect(showing()).toEqual(['menu']);
  });

  it('shows one at a time on a phone, over the map', async () => {
    const { table, open, room } = setup(390);
    await open('sheet');
    expect(await open('log')).toEqual(['log']);
    expect(await open('menu')).toEqual(['menu']);
    expect(room()).toEqual(['0px', '0px', '390px']);
    expect(table.classList.contains('is-wide')).toBe(false);
  });

  it('lets a note lie over the sheet, until the sheet is asked for again', async () => {
    const { open, get } = setup(390);
    await open('sheet');
    expect(await open('note')).toEqual(['sheet', 'note']);
    get('sheet').hidden = true;
    await Promise.resolve();
    expect(await open('sheet')).toEqual(['sheet']);
  });
});
