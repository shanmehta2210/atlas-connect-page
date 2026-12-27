// online-client/toolbar.mts
/**
 * The join page's toolbar, like Atlas's main toolbar: Move, Measure with its shape flyout, Laser
 * and Dice, and More tools for what does not fit (`playerToolbar.ts` decides which). On a narrow
 * screen it is one row that scrolls instead, with the page's other buttons in it (`setRow`). It shows
 * the state the page gives it and hands clicks back; the tools themselves live in the map view.
 */
import {
  CLEAR_OWN_TEMPLATES_LABEL, hiddenControls, isControlActive, isMoveGroupTool, LASER_COLOR_HINT, LASER_SIZE_MAX, LASER_SIZE_MIN, laserSwatches, MEASURE_ABOUT, MEASURE_OPTIONS_LABEL,
  MEASURE_SHAPE_OPTIONS, measureIcon, MORE_TOOLS_LABEL, MOVE_OPTIONS_LABEL, MOVE_TOOL_OPTIONS, moveIcon, TEMPLATE_ABOUT, TEMPLATE_OPTIONS_LABEL, TEMPLATE_SHAPE_OPTIONS, TOOLBAR_CONTROLS,
  type ToolbarControlId, type ToolbarState,
} from '../src/app/online/page/playerToolbar';
import { toolIconUrl, type ToolIconName } from '../src/app/online/page/toolIcons';
import type { MeasureChoice } from '../src/app/online/view/tools/MeasureTool';
import type { PlayerTool } from '../src/app/online/view/tools/PlayerTools';
import type { TemplateShape } from '../src/app/online/tools/templates';
import type { ToolbarFitLayout } from '../src/app/packages/components/toolbar/toolbarFit';
import { iconElement, setIcon } from './icons.mts';
import { barSlider, showFill } from './slider.mts';

export interface PageToolbarOptions {
  root: HTMLElement;
  onTool(tool: PlayerTool): void;
  onShape(shape: MeasureChoice): void;
  /** A shape from the Template tool's menu; without it the menu does not show. */
  onTemplateShape?(shape: TemplateShape): void;
  /** Clear my templates, from the same menu. */
  onClearTemplates?(): void;
  onLaserColor(color: string): void;
  /** The laser's size from the Move menu's slider; without it no slider shows. */
  onLaserSize?(size: number): void;
  onDice(): void;
  /** Whether this toolbar's surface has the keyboard: inside Obsidian other panes' Escape must not close its menus. The page always does. */
  active?: () => boolean;
  /** The document whose keys and clicks the toolbar watches; the page's by default. */
  doc?: Document;
  /** Tests pass their own; the page measures rendered widths and reads the bar's style. */
  measure?: (element: HTMLElement) => number;
  layout?: () => ToolbarFitLayout;
  /** The width the bar's place has just now, between open side panels; the whole table's by default. */
  room?: () => number;
}

/** What the player's colour is for: everything of theirs others see, not the laser alone. */
export const PLAYER_COLOR_HINT = 'Everyone sees your laser, pings, templates and spells in it.';

/** The page's side gutter, on each side of the bar. */
const GUTTER = 16;
/** How far an open menu keeps from the table's edges. */
const MENU_MARGIN = 12;

interface Control {
  item: HTMLElement;
  button: HTMLButtonElement;
  /** Its entry in More tools, shown while the control is in there. */
  entry: HTMLButtonElement;
}

function toolButton(label: string, icon: ToolIconName): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tool-button';
  button.setAttribute('aria-label', label);
  // The tooltip in style.css reads it; a `title` would show the browser's own instead.
  button.dataset.label = label;
  button.append(iconElement(toolIconUrl(icon)));
  return button;
}

function menu(): HTMLElement {
  const element = document.createElement('div');
  element.className = 'toolbar-menu';
  element.setAttribute('role', 'menu');
  element.hidden = true;
  return element;
}

/**
 * Keeps an open menu on the screen. It hangs from its button's right edge, so on a phone the menu of a button on the
 * left would run off the side: it moves sideways by what is missing (`--menu-shift`), and one taller than the room it
 * opens into scrolls (`--menu-room`). A menu of the row that scrolls stands on the screen itself, over its button
 * (`--menu-left`, `--menu-bottom`): inside the row it would be cut off.
 */
export function keepMenuInside(element: HTMLElement, bounds: { left: number; right: number; top: number; bottom: number }): void {
  element.style.removeProperty('--menu-shift');
  element.style.removeProperty('--menu-room');
  const row = element.closest('.toolbar.is-row')?.getBoundingClientRect();
  if (row) element.style.removeProperty('--menu-left');
  const box = element.getBoundingClientRect();
  if (box.width <= 0) return;
  if (row) {
    const from = element.parentElement!.getBoundingClientRect().left;
    const room = Math.floor(row.top - MENU_MARGIN - bounds.top - MENU_MARGIN);
    element.style.setProperty('--menu-left', `${Math.round(Math.max(bounds.left + MENU_MARGIN, Math.min(from, bounds.right - MENU_MARGIN - box.width)))}px`);
    element.style.setProperty('--menu-bottom', `${Math.round(window.innerHeight - row.top + MENU_MARGIN)}px`);
    if (box.height > room) element.style.setProperty('--menu-room', `${Math.max(120, room)}px`);
    return;
  }
  // Of a menu wider than the screen, the left edge stays in sight: its words start there.
  const shift = Math.max(bounds.left + MENU_MARGIN - box.left, Math.min(0, bounds.right - MENU_MARGIN - box.right));
  if (shift !== 0) element.style.setProperty('--menu-shift', `${Math.round(shift)}px`);
  const anchor = element.parentElement?.getBoundingClientRect();
  const above = !anchor || box.bottom <= anchor.top + 1;
  const room = Math.floor(above ? box.bottom - bounds.top - MENU_MARGIN : bounds.bottom - MENU_MARGIN - box.top);
  if (box.height > room) element.style.setProperty('--menu-room', `${Math.max(120, room)}px`);
}

/** What a tool does, at the top of its menu: Measure and Template offer the same shapes for different things, and a phone shows no tooltip. */
function menuAbout(about: { title: string; text: string }): HTMLElement {
  const element = document.createElement('div');
  element.className = 'menu-about';
  const title = document.createElement('span');
  title.className = 'menu-label';
  title.textContent = about.title;
  const text = document.createElement('p');
  text.className = 'menu-hint';
  text.textContent = about.text;
  element.append(title, text);
  return element;
}

function menuEntry(label: string, icon: ToolIconName, onSelect: () => void): HTMLButtonElement {
  const entry = document.createElement('button');
  entry.type = 'button';
  entry.className = 'menu-entry';
  entry.setAttribute('role', 'menuitem');
  const text = document.createElement('span');
  text.textContent = label;
  entry.append(iconElement(toolIconUrl(icon)), text);
  entry.addEventListener('click', onSelect);
  return entry;
}

/** The chevron of a split button, as in Atlas: it opens the flyout next to the tool. */
function chevronButton(label: string, onClick: () => void): HTMLButtonElement {
  const chevron = document.createElement('button');
  chevron.type = 'button';
  chevron.className = 'tool-chevron';
  chevron.setAttribute('aria-label', label);
  chevron.setAttribute('aria-haspopup', 'menu');
  chevron.setAttribute('aria-expanded', 'false');
  chevron.append(iconElement(toolIconUrl('chevron-down')));
  chevron.addEventListener('click', onClick);
  return chevron;
}

type OpenMenu = 'measure' | 'template' | 'laser' | 'more';

export class PageToolbar {
  private state: ToolbarState = {
    tool: 'move', shape: 'line', templateShape: 'circle', ownTemplates: false,
    diceOpen: false, measureMenuOpen: false, templateMenuOpen: false, laserMenuOpen: false, laserColor: '',
  };
  private readonly controls = new Map<ToolbarControlId, Control>();
  private readonly widths = new Map<ToolbarControlId, number>();
  private readonly chevron: HTMLButtonElement;
  private readonly flyout: HTMLElement;
  private readonly templateChevron: HTMLButtonElement | null = null;
  private readonly templateFlyout: HTMLElement | null = null;
  private readonly clearTemplatesEntry: HTMLButtonElement | null = null;
  /** The shapes in the two menus: the one in use is marked. */
  private readonly shapeEntries = new Map<MeasureChoice, HTMLButtonElement>();
  private readonly templateEntries = new Map<TemplateShape, HTMLButtonElement>();
  private readonly laserChevron: HTMLButtonElement;
  private readonly laserFlyout: HTMLElement;
  private readonly swatchButtons = new Map<string, HTMLButtonElement>();
  private sizeInput: HTMLInputElement | null = null;
  private sizeValue: HTMLElement | null = null;
  /** The Move group's tool its button shows: the one in use, else the last one used. */
  private moveTool: 'move' | 'laser' | 'ping' = 'move';
  private readonly more: HTMLElement;
  private readonly moreButton: HTMLButtonElement;
  private readonly moreMenu: HTMLElement;
  private moreWidth = 0;
  /** The board's own buttons (2D/3D, Eyes, AR) at the bar's end; More tools makes room for them. */
  private group: HTMLElement | null = null;
  /** Whether the bar is the one row that scrolls. */
  private row = false;
  private readonly listeners = new AbortController();
  private resizeObserver: ResizeObserver | null = null;
  private shown: MutationObserver | null = null;

  constructor(private readonly options: PageToolbarOptions) {
    const { root } = options;
    root.replaceChildren();
    this.moreMenu = menu();
    for (const control of TOOLBAR_CONTROLS) {
      const item = document.createElement('div');
      item.className = 'toolbar-item';
      item.dataset.control = control.id;
      const button = toolButton(control.label, control.icon);
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => (control.id === 'move' ? this.activateMove() : this.activate(control.id)));
      item.append(button);
      root.append(item);
      const entry = menuEntry(control.label, control.icon, () => {
        this.closeMenus();
        if (control.id === 'move') this.activateMove();
        else this.activate(control.id);
      });
      this.moreMenu.append(entry);
      this.controls.set(control.id, { item, button, entry });
    }
    // Measure is a split button, as in Atlas: the tool, and a chevron that opens the shapes.
    const measure = this.controls.get('measure')!.item;
    measure.classList.add('tool-group');
    this.chevron = chevronButton(MEASURE_OPTIONS_LABEL, () => this.setMenu(this.state.measureMenuOpen ? null : 'measure'));
    this.flyout = menu();
    this.flyout.append(menuAbout(MEASURE_ABOUT));
    for (const option of MEASURE_SHAPE_OPTIONS) {
      const entry = menuEntry(option.label, option.icon, () => {
        this.closeMenus();
        options.onShape(option.shape);
      });
      entry.setAttribute('role', 'menuitemradio');
      this.shapeEntries.set(option.shape, entry);
      this.flyout.append(entry);
    }
    measure.append(this.chevron, this.flyout);
    // Template too: its shapes, and clearing the player's own templates.
    if (options.onTemplateShape) {
      const template = this.controls.get('template')!.item;
      template.classList.add('tool-group');
      this.templateChevron = chevronButton(TEMPLATE_OPTIONS_LABEL, () => this.setMenu(this.state.templateMenuOpen ? null : 'template'));
      this.templateFlyout = menu();
      this.templateFlyout.append(menuAbout(TEMPLATE_ABOUT));
      for (const option of TEMPLATE_SHAPE_OPTIONS) {
        const entry = menuEntry(option.label, option.icon, () => {
          this.closeMenus();
          options.onTemplateShape?.(option.shape);
        });
        entry.setAttribute('role', 'menuitemradio');
        this.templateEntries.set(option.shape, entry);
        this.templateFlyout.append(entry);
      }
      this.clearTemplatesEntry = menuEntry(CLEAR_OWN_TEMPLATES_LABEL, 'eraser', () => {
        this.closeMenus();
        options.onClearTemplates?.();
      });
      this.clearTemplatesEntry.classList.add('menu-entry--separated');
      this.templateFlyout.append(this.clearTemplatesEntry);
      template.append(this.templateChevron, this.templateFlyout);
    }
    // Move is Atlas's Move group: the tool in use on its button, and a chevron to Move, Laser and Ping and the laser's colours.
    const move = this.controls.get('move')!.item;
    move.classList.add('tool-group');
    this.laserChevron = chevronButton(MOVE_OPTIONS_LABEL, () => this.setMenu(this.state.laserMenuOpen ? null : 'laser'));
    this.laserFlyout = this.laserMenu();
    // As Atlas's Move menu: its tools, ticked when in use, above the laser's colour and size.
    const tools = document.createElement('div');
    tools.className = 'menu-section';
    for (const option of MOVE_TOOL_OPTIONS) {
      const entry = menuEntry(option.menuLabel, option.icon, () => {
        this.closeMenus();
        this.moveTool = option.tool;
        if (this.state.tool !== option.tool) options.onTool(option.tool);
      });
      entry.setAttribute('role', 'menuitemradio');
      entry.dataset.tool = option.tool;
      const tick = document.createElement('span');
      tick.className = 'menu-check';
      tick.append(iconElement(toolIconUrl('check')));
      entry.prepend(tick);
      tools.append(entry);
    }
    this.laserFlyout.prepend(tools);
    move.append(this.laserChevron, this.laserFlyout);
    // More tools comes last and shows only while something is in it.
    this.more = document.createElement('div');
    this.more.className = 'toolbar-item toolbar-more';
    this.more.hidden = true;
    this.moreButton = toolButton(MORE_TOOLS_LABEL, 'ellipsis');
    this.moreButton.setAttribute('aria-haspopup', 'menu');
    this.moreButton.setAttribute('aria-expanded', 'false');
    this.moreButton.addEventListener('click', () => this.setMenu(this.moreMenu.hidden ? 'more' : null));
    this.more.append(this.moreButton, this.moreMenu);
    root.append(this.more);
    this.bind();
    this.render();
  }

  /** Puts the board's own buttons (2D/3D, Eyes, AR, with their menus) at the end of the bar, after a rule. */
  addGroup(element: HTMLElement): void {
    element.classList.add('toolbar-group');
    this.group = element;
    this.options.root.append(element);
    this.fit();
  }

  /**
   * Makes the bar one row that scrolls, holding `order` from its start: its own controls by name, and other buttons of
   * the page, which the caller takes back before it asks for the plain bar again (null).
   */
  setRow(order: ReadonlyArray<ToolbarControlId | HTMLElement> | null): void {
    const { root } = this.options;
    if (order === null && !this.row) return;
    this.row = order !== null;
    this.closeMenus();
    root.classList.toggle('is-row', this.row);
    const placed = (order ?? TOOLBAR_CONTROLS.map(({ id }) => id)).map((each) => (typeof each === 'string' ? this.controls.get(each)!.item : each));
    root.append(...placed, this.more, ...(this.group ? [this.group] : []));
    this.fit();
  }

  /** The page's tool, shape or tray changed. */
  update(state: Partial<Pick<ToolbarState, 'tool' | 'shape' | 'templateShape' | 'ownTemplates' | 'diceOpen' | 'laserColor' | 'laserSize'>>): void {
    this.state = { ...this.state, ...state };
    this.render();
  }

  /** Moves controls into More tools until the rest fit; run once the bar is shown and on every resize. */
  fit(): void {
    // A hidden table has no width: fit once it is shown and has a real size.
    if (this.layout().available <= 0) return;
    for (const [id, control] of this.controls) if (!control.item.hidden) this.widths.set(id, this.measureOf(control.item));
    if (!this.more.hidden) this.moreWidth = this.measureOf(this.more);
    const hidden = this.row ? new Set<string>() : hiddenControls(this.widths, this.state, this.layout());
    for (const [id, control] of this.controls) {
      control.item.hidden = hidden.has(id);
      control.entry.hidden = !hidden.has(id);
    }
    this.more.hidden = hidden.size === 0;
    if (this.more.hidden && !this.moreMenu.hidden) {
      this.setMenu(this.state.measureMenuOpen ? 'measure' : this.state.templateMenuOpen ? 'template' : this.state.laserMenuOpen ? 'laser' : null);
    }
    this.placeMenu();
    this.showEdges();
  }

  /** Which end of the row has more beyond it. */
  private showEdges(): void {
    const { root } = this.options;
    const beyond = root.scrollWidth - root.clientWidth;
    root.classList.toggle('has-before', this.row && root.scrollLeft > 2);
    root.classList.toggle('has-after', this.row && root.scrollLeft < beyond - 2);
  }

  /** The open menu, kept on the screen; again whenever the bar is laid out or the page turns. */
  private placeMenu(): void {
    const open = [this.flyout, this.templateFlyout, this.laserFlyout, this.moreMenu].find((each) => each?.hidden === false);
    const table = this.options.root.parentElement;
    if (open && table) keepMenuInside(open, table.getBoundingClientRect());
  }

  closeMenus(): void {
    this.setMenu(null);
  }

  dispose(): void {
    this.listeners.abort();
    this.resizeObserver?.disconnect();
    this.shown?.disconnect();
  }

  /** The Move group's button: as in Atlas it keeps its tool in use, and from another tool goes back to the group's. */
  private activateMove(): void {
    if (this.state.tool !== this.moveTool) this.options.onTool(this.moveTool);
  }

  private activate(id: ToolbarControlId): void {
    if (id !== 'dice') return this.options.onTool(id);
    // The tray opens where the menus do: an open one would lie under it.
    this.closeMenus();
    this.options.onDice();
  }

  /** The laser's part of the Move menu, as Atlas's: Laser colour with a swatch per colour and the hint, then Laser size. */
  private laserMenu(): HTMLElement {
    const flyout = menu();
    flyout.classList.add('swatch-menu');
    const colourLabel = document.createElement('span');
    colourLabel.className = 'menu-label';
    colourLabel.textContent = 'Your colour';
    const grid = document.createElement('div');
    grid.className = 'swatch-grid';
    for (const swatch of laserSwatches('')) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'swatch';
      button.setAttribute('role', 'menuitemradio');
      button.setAttribute('aria-label', swatch.ariaLabel);
      button.style.setProperty('--swatch', swatch.value);
      const check = document.createElement('span');
      check.className = 'swatch-check';
      check.append(iconElement(toolIconUrl('check')));
      button.append(check);
      button.addEventListener('click', () => {
        this.closeMenus();
        this.options.onLaserColor(swatch.value);
      });
      this.swatchButtons.set(swatch.value, button);
      grid.append(button);
    }
    const hint = document.createElement('p');
    hint.className = 'menu-hint';
    hint.textContent = `${PLAYER_COLOR_HINT} ${LASER_COLOR_HINT}`;
    flyout.append(colourLabel, grid, hint);
    if (this.options.onLaserSize) {
      const row = document.createElement('div');
      row.className = 'menu-slider';
      const head = document.createElement('div');
      head.className = 'menu-slider-head';
      const label = document.createElement('span');
      label.className = 'menu-label';
      label.textContent = 'Laser size';
      const value = document.createElement('span');
      value.className = 'menu-slider-value';
      head.append(label, value);
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(LASER_SIZE_MIN);
      input.max = String(LASER_SIZE_MAX);
      input.step = '1';
      input.setAttribute('aria-label', 'Laser size');
      barSlider(input);
      input.addEventListener('input', () => {
        const size = Math.round(Number(input.value));
        value.textContent = size + 'px';
        this.options.onLaserSize?.(size);
      });
      row.append(head, input);
      flyout.append(row);
      this.sizeInput = input;
      this.sizeValue = value;
    }
    return flyout;
  }

  /** Opens one menu and closes the others; an open flyout keeps its tool in the bar. */
  private setMenu(open: OpenMenu | null): void {
    this.state = { ...this.state, measureMenuOpen: open === 'measure', templateMenuOpen: open === 'template', laserMenuOpen: open === 'laser' };
    this.flyout.hidden = open !== 'measure';
    this.chevron.setAttribute('aria-expanded', String(open === 'measure'));
    if (this.templateFlyout) this.templateFlyout.hidden = open !== 'template';
    this.templateChevron?.setAttribute('aria-expanded', String(open === 'template'));
    this.laserFlyout.hidden = open !== 'laser';
    this.laserChevron.setAttribute('aria-expanded', String(open === 'laser'));
    this.moreMenu.hidden = open !== 'more';
    this.moreButton.setAttribute('aria-expanded', String(open === 'more'));
    this.fit();
  }

  private anyMenuOpen(): boolean {
    return !this.flyout.hidden || this.templateFlyout?.hidden === false || !this.laserFlyout.hidden || !this.moreMenu.hidden;
  }

  private render(): void {
    for (const [id, control] of this.controls) {
      const active = isControlActive(id, this.state);
      control.button.setAttribute('aria-pressed', String(active));
      control.button.classList.toggle('is-active', active);
      control.entry.classList.toggle('is-active', active);
    }
    if (isMoveGroupTool(this.state.tool)) this.moveTool = this.state.tool;
    const move = this.controls.get('move')!;
    const moveLabel = MOVE_TOOL_OPTIONS.find((option) => option.tool === this.moveTool)?.label ?? 'Move';
    const moveUrl = toolIconUrl(moveIcon(this.moveTool));
    setIcon(move.button, moveUrl);
    move.button.setAttribute('aria-label', moveLabel);
    move.button.dataset.label = moveLabel;
    setIcon(move.entry, moveUrl);
    for (const entry of this.laserFlyout.querySelectorAll<HTMLButtonElement>('.menu-section .menu-entry')) {
      const chosen = entry.dataset.tool === this.state.tool;
      entry.setAttribute('aria-checked', String(chosen));
      entry.classList.toggle('is-checked', chosen);
    }
    const size = Math.round(this.state.laserSize ?? 16);
    if (this.sizeInput && this.sizeInput.ownerDocument.activeElement !== this.sizeInput) {
      this.sizeInput.value = String(size);
      showFill(this.sizeInput);
    }
    if (this.sizeValue) this.sizeValue.textContent = size + 'px';
    const measure = this.controls.get('measure')!;
    const icon = toolIconUrl(measureIcon(this.state.shape));
    setIcon(measure.button, icon);
    setIcon(measure.entry, icon);
    // Template keeps its own icon: with its shape's it looked like a second Measure button (a ruler, a circle).
    const mark = (entry: HTMLButtonElement, chosen: boolean): void => {
      entry.setAttribute('aria-checked', String(chosen));
      entry.classList.toggle('is-active', chosen);
    };
    for (const [shape, entry] of this.shapeEntries) mark(entry, shape === this.state.shape);
    for (const [shape, entry] of this.templateEntries) mark(entry, shape === this.state.templateShape);
    if (this.clearTemplatesEntry) this.clearTemplatesEntry.disabled = !this.state.ownTemplates;
    const current = this.state.laserColor.toLowerCase();
    for (const [value, button] of this.swatchButtons) {
      button.setAttribute('aria-checked', String(value === current));
      button.classList.toggle('is-selected', value === current);
    }
    this.fit();
  }

  private bind(): void {
    const { signal } = this.listeners;
    const { root } = this.options;
    // An open menu takes Escape first: closing it is all Escape does then.
    const doc = this.options.doc ?? document;
    doc.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.anyMenuOpen() || this.options.active?.() === false) return;
      event.stopImmediatePropagation();
      this.closeMenus();
    }, { capture: true, signal });
    doc.addEventListener('pointerdown', (event) => {
      if (event.target instanceof Node && root.contains(event.target)) return;
      if (this.anyMenuOpen()) this.closeMenus();
    }, { signal });
    root.addEventListener('scroll', () => {
      this.placeMenu();
      this.showEdges();
    }, { passive: true, signal });
    // A mouse's wheel goes along the row.
    root.addEventListener('wheel', (event) => { if (this.row && event.deltaX === 0) root.scrollLeft += event.deltaY; }, { passive: true, signal });
    // One of the page's buttons came or went.
    this.shown = new MutationObserver(() => this.showEdges());
    this.shown.observe(root, { attributes: true, attributeFilter: ['hidden'], subtree: true });
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', () => this.fit(), { signal });
      return;
    }
    this.resizeObserver = new ResizeObserver(() => this.fit());
    this.resizeObserver.observe(root.parentElement ?? root);
  }

  /** The board buttons' width and the gap before them; nothing while none shows. */
  private groupWidth(gap: number): number {
    const group = this.group;
    if (!group || group.hidden || ![...group.querySelectorAll<HTMLButtonElement>(':scope > button')].some((button) => !button.hidden)) return 0;
    return this.measureOf(group) + gap;
  }

  private measureOf(element: HTMLElement): number {
    return this.options.measure?.(element) ?? element.getBoundingClientRect().width;
  }

  private layout(): ToolbarFitLayout {
    if (this.options.layout) return this.options.layout();
    const { root } = this.options;
    const style = getComputedStyle(root);
    const px = (value: string): number => Number.parseFloat(value) || 0;
    return {
      // The board's buttons stay in the bar: the tools fit in what they leave.
      available: (this.options.room?.() ?? root.parentElement?.clientWidth ?? window.innerWidth) - 2 * GUTTER - this.groupWidth(px(style.columnGap)),
      chrome: px(style.paddingLeft) + px(style.paddingRight) + px(style.borderLeftWidth) + px(style.borderRightWidth),
      gap: px(style.columnGap),
      overflowButtonWidth: this.moreWidth || this.measureOf(this.moreButton),
    };
  }
}
