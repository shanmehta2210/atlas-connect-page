// online-client/tableLayout.mts
/**
 * Where the side panels leave room. On a wide window the sheet and the dice log stand at the left, beside each other, and the menu at the
 * right, and the map with everything that floats over it takes what is left between them (`--side`, `--end` and `--room`, read by `style.css`).
 * On a phone a panel lies over the lower part of the map, one at a time, with the buttons that open them under it; the same goes for a
 * window too narrow to keep a piece of the map between its panels.
 */
export interface SidePanel {
  element: HTMLElement;
  at: 'left' | 'right';
  close(): void;
  /** A panel that opens in another's place, over it (a note over the sheet): neither closes the other. */
  over?: HTMLElement;
}

/** As in `style.css`: up to this width the panels come from below. */
export const PHONE_WIDTH = 720;
/** The least of the map that stays between the panels. */
const LEAST_ROOM = 340;
/** From this room on the other buttons stand beside the toolbar; with less, all are one row (`PageToolbar.setRow`). A finger's are larger. */
const WIDE_ROOM = 840;
const WIDE_ROOM_TOUCH = 1000;
/** And what those take of it, on both sides of the toolbar in its middle. */
const BESIDE_TOOLBAR = 480;

const coarsePointer = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

export class TableLayout {
  private readonly observer: MutationObserver;
  private readonly sizes: ResizeObserver | null;
  /** The panels that were open, in the order they were opened. */
  private open: SidePanel[] = [];
  private settling = false;
  /** What the panels leave of the window's width, and what of that the toolbar may have. */
  room = 0;
  toolbarRoom = 0;
  /** Whether the other buttons stand beside the toolbar, and whether they are the tabs under a phone's open panel. */
  wide = false;
  tabs = false;

  /** `changed`: the room is another, after the page has it. */
  constructor(private readonly table: HTMLElement, private readonly panels: readonly SidePanel[], private readonly changed: () => void = () => undefined) {
    this.observer = new MutationObserver(() => this.update());
    for (const { element } of panels) this.observer.observe(element, { attributes: true, attributeFilter: ['hidden'] });
    this.sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.update());
    this.sizes?.observe(table);
    this.update();
  }

  dispose(): void {
    this.observer.disconnect();
    this.sizes?.disconnect();
  }

  update(): void {
    const { table } = this;
    const width = table.clientWidth;
    if (this.settling || table.hidden || !(width > 0)) return;
    this.settling = true;
    const phone = width <= PHONE_WIDTH;
    const showing = this.panels.filter(({ element }) => !element.hidden);
    this.open = [...this.open.filter((panel) => showing.includes(panel)), ...showing.filter((panel) => !this.open.includes(panel))];
    table.classList.toggle('has-panel', this.open.length > 0);
    // Asked for again, what a panel lay over comes to light.
    const covering = this.open.slice(0, -1).find(({ over }) => over !== undefined && over === this.open.at(-1)!.element);
    if (covering) {
      covering.close();
      this.open = this.open.filter((panel) => panel !== covering);
    }
    let { side, end } = this.taken(phone);
    // The one opened last stays, with what it lies over.
    while (this.open.length > 1 && (phone || width - side - end < LEAST_ROOM)) {
      const last = this.open.at(-1)!;
      const first = this.open.find((panel) => panel !== last && panel.element !== last.over);
      if (!first) break;
      first.close();
      this.open = this.open.filter((panel) => panel !== first);
      ({ side, end } = this.taken(phone));
    }
    // Alone, a panel may lie over nearly all of a narrow window.
    this.room = Math.max(0, width - side - end);
    for (const [name, value] of [['--side', side], ['--end', end], ['--room', this.room]] as const) table.style.setProperty(name, `${value}px`);
    this.wide = this.room >= (coarsePointer() ? WIDE_ROOM_TOUCH : WIDE_ROOM);
    this.tabs = phone && this.open.length > 0;
    this.toolbarRoom = this.wide ? this.room - BESIDE_TOOLBAR : this.room;
    table.classList.toggle('is-wide', this.wide);
    this.settling = false;
    this.changed();
  }

  /** What the open panels take of each side. */
  private taken(phone: boolean): { side: number; end: number } {
    const most = { left: 0, right: 0 };
    if (!phone) {
      const { width, left: from } = this.table.getBoundingClientRect();
      for (const { element, at } of this.open) {
        const box = element.getBoundingClientRect();
        most[at] = Math.max(most[at], Math.round(at === 'left' ? box.right - from : from + width - box.left));
      }
    }
    return { side: most.left, end: most.right };
  }
}
