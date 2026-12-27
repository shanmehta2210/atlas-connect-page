import { describe, expect, it } from 'vitest';
import { keepMenuInside, PageToolbar } from '../../../online-client/toolbar.mts';
import { toolIconUrl } from '../../../src/app/online/page/toolIcons';

function setup(available = 1000) {
  document.body.innerHTML = '<section><nav id="toolbar"></nav></section>';
  const root = document.getElementById('toolbar')!;
  const calls: string[] = [];
  const toolbar = new PageToolbar({
    root,
    onTool: (tool) => calls.push(`tool ${tool}`),
    onShape: (shape) => calls.push(`shape ${shape}`),
    onTemplateShape: (shape) => calls.push(`template ${shape}`),
    onClearTemplates: () => calls.push('clear templates'),
    onLaserColor: (color) => calls.push(`color ${color}`),
    onLaserSize: (size) => calls.push(`size ${size}`),
    onDice: () => calls.push('dice'),
    measure: (element) => (element.dataset.control === 'measure' || element.dataset.control === 'move' ? 56 : 36),
    layout: () => ({ available, chrome: 19, gap: 8, overflowButtonWidth: 36 }),
  });
  const button = (label: string): HTMLButtonElement => root.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
  const entries = (selector: string): HTMLButtonElement[] => [...root.querySelectorAll<HTMLButtonElement>(`${selector} .menu-entry`)];
  return { root, toolbar, calls, button, entries };
}

describe('the join page toolbar', () => {
  it('shows Move, Measure and Dice with tooltips and icons, Move pressed, and no native tooltip', () => {
    const { root, button } = setup();
    for (const label of ['Move', 'Measure', 'Dice']) expect(button(label).dataset.label).toBe(label);
    expect(button('Move').getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('[data-control="laser"], [data-control="ping"]')).toBeNull();
    expect(button('Move').querySelector<HTMLElement>('.tool-icon')?.style.getPropertyValue('--icon')).toBe(toolIconUrl('hand'));
    expect(root.querySelector('[title]')).toBeNull();
  });

  it("is one row that holds everything where it is narrow, the page's own buttons between its tools, and gives them back", () => {
    const { root, toolbar, button } = setup(120);
    const shown = (): string[] => [...root.children].filter((each) => !(each as HTMLElement).hidden).map((each) => (each as HTMLElement).dataset.control ?? each.id);
    toolbar.fit();
    expect(button('More tools').closest<HTMLElement>('.toolbar-more')!.hidden).toBe(false);
    const [sheet, log] = ['sheet', 'log'].map((id) => Object.assign(document.createElement('button'), { id }));
    toolbar.setRow(['move', sheet!, 'measure', 'dice', log!, 'template']);
    expect([root.classList.contains('is-row'), shown()]).toEqual([true, ['move', 'sheet', 'measure', 'dice', 'log', 'template']]);
    // Its edges tell where there is more.
    Object.defineProperties(root, { scrollWidth: { value: 500 }, clientWidth: { value: 300 } });
    const edges = (): boolean[] => ['has-before', 'has-after'].map((name) => root.classList.contains(name));
    root.dispatchEvent(new Event('scroll'));
    expect(edges()).toEqual([false, true]);
    root.dispatchEvent(new WheelEvent('wheel', { deltaY: 200 }));
    root.dispatchEvent(new Event('scroll'));
    expect(edges()).toEqual([true, false]);
    document.body.append(sheet!, log!);
    toolbar.setRow(null);
    expect([root.classList.contains('is-row'), edges(), [...root.children].map((each) => (each as HTMLElement).dataset.control ?? 'more')]).toEqual([false, [false, false], ['move', 'measure', 'template', 'dice', 'more']]);
    expect(button('More tools').closest<HTMLElement>('.toolbar-more')!.hidden).toBe(false);
  });

  it('keeps Laser and Ping in the Move group, as Atlas does: its menu, its colours, and its face showing the tool in use', () => {
    const { root, toolbar, calls, button } = setup();
    button('Move options').click();
    const items = [...root.querySelectorAll<HTMLButtonElement>('[data-control="move"] .menu-entry')];
    expect(items.map((entry) => entry.textContent)).toEqual(['Move/Select', 'Laser Pointer', 'Ping']);
    expect(root.querySelectorAll('[data-control="move"] .swatch').length).toBeGreaterThan(0);
    items[1]!.click();
    button('Move options').click();
    root.querySelector<HTMLButtonElement>('[data-control="move"] .swatch')!.click();
    expect(calls).toEqual(['tool laser', 'color #ff0059']);
    toolbar.update({ tool: 'laser' });
    const face = root.querySelector<HTMLButtonElement>('[data-control="move"] .tool-button')!;
    expect(face.getAttribute('aria-label')).toBe('Laser');
    expect(face.getAttribute('aria-pressed')).toBe('true');
    expect(face.querySelector<HTMLElement>('.tool-icon')?.style.getPropertyValue('--icon')).toBe(toolIconUrl('flashlight'));
    // As in Atlas, the face keeps the tool in use; from another tool it goes back to the group's last.
    face.click();
    expect(calls).toEqual(['tool laser', 'color #ff0059']);
    toolbar.update({ tool: 'measure' });
    expect(face.getAttribute('aria-label')).toBe('Laser');
    face.click();
    expect(calls.at(-1)).toBe('tool laser');
  });

  it("lays the Move menu out as Atlas's: ticked tools, Laser colour with ticked swatches and its hint, and Laser size", () => {
    const { root, toolbar, calls, button } = setup();
    toolbar.update({ tool: 'laser', laserColor: '#00a9ff', laserSize: 24 });
    button('Move options').click();
    const menu = root.querySelector<HTMLElement>('[data-control="move"] .toolbar-menu')!;
    const items = [...menu.querySelectorAll<HTMLButtonElement>('.menu-entry')];
    expect(items.map((entry) => entry.textContent)).toEqual(['Move/Select', 'Laser Pointer', 'Ping']);
    expect(items.map((entry) => entry.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    expect(menu.querySelector('.menu-label')?.textContent).toBe('Your colour');
    const picked = menu.querySelector<HTMLButtonElement>('.swatch.is-selected')!;
    expect(picked.getAttribute('aria-label')).toBe('Sky blue');
    expect(picked.querySelector('.swatch-check')).not.toBeNull();
    expect(menu.querySelector('.menu-hint')?.textContent).toMatch(/colour-blind/);
    expect(menu.querySelector('.menu-hint')?.textContent).toMatch(/pings, templates and spells/);
    const size = menu.querySelector<HTMLInputElement>('input[type="range"][aria-label="Laser size"]')!;
    expect([size.min, size.max, size.value]).toEqual(['8', '100', '24']);
    expect(menu.querySelector('.menu-slider-value')?.textContent).toBe('24px');
    size.value = '40';
    size.dispatchEvent(new Event('input'));
    expect(calls).toEqual(['size 40']);
    toolbar.closeMenus();
  });

  it('hands clicks to the page and shows the state the page gives it', () => {
    const { toolbar, calls, button } = setup();
    button('Dice').click();
    expect(calls).toEqual(['dice']);
    toolbar.update({ tool: 'ping', diceOpen: true });
    expect(button('Ping').getAttribute('aria-pressed')).toBe('true');
    expect(button('Dice').classList.contains('is-active')).toBe(true);
  });

  it('offers the measure shapes in a flyout and shows the shape in use', () => {
    const { toolbar, calls, button, entries } = setup();
    button('Measure options').click();
    expect(button('Measure options').getAttribute('aria-expanded')).toBe('true');
    const shapes = entries('[data-control="measure"]');
    expect(shapes.map((entry) => entry.textContent)).toEqual(['Line', 'Circle/Sphere', 'Cone']);
    shapes[2]!.click();
    expect(calls).toEqual(['shape cone']);
    expect(button('Measure options').getAttribute('aria-expanded')).toBe('false');
    toolbar.update({ tool: 'measure', shape: 'cone' });
    expect(button('Measure').querySelector<HTMLElement>('.tool-icon')?.style.getPropertyValue('--icon')).toBe(toolIconUrl('triangle'));
  });

  it("offers the Template tool's own shapes and Clear my templates, only while the player has some", () => {
    const { toolbar, calls, button, entries } = setup();
    button('Template options').click();
    const items = entries('[data-control="template"]');
    expect(items.map((entry) => entry.textContent)).toEqual(['Line', 'Circle/Sphere', 'Square/Cube', 'Cone', 'Clear my templates']);
    expect(items[4]!.disabled).toBe(true);
    items[2]!.click();
    toolbar.update({ tool: 'template', templateShape: 'square', ownTemplates: true });
    // The button keeps its own icon, so it never looks like a second Measure; the menu marks the shape in use.
    expect(button('Template').querySelector<HTMLElement>('.tool-icon')?.style.getPropertyValue('--icon')).toBe(toolIconUrl('shapes'));
    expect(items.slice(0, 4).map((entry) => entry.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true', 'false']);
    expect(items[4]!.disabled).toBe(false);
    button('Template options').click();
    items[4]!.click();
    expect(calls).toEqual(['template square', 'clear templates']);
  });

  it('closes an open menu when the dice tray opens over it', () => {
    const { root, calls, button } = setup();
    button('Measure options').click();
    const open = (): number => [...root.querySelectorAll<HTMLElement>('.toolbar-menu')].filter(({ hidden }) => !hidden).length;
    expect(open()).toBe(1);
    button('Dice').click();
    expect(open()).toBe(0);
    expect(calls).toEqual(['dice']);
  });

  it('says in the two menus with shapes what each is for: a measurement of your own, or an area for everyone', () => {
    const { root } = setup();
    const about = (control: string): string => root.querySelector(`[data-control="${control}"] .menu-about`)?.textContent ?? '';
    expect(about('measure')).toMatch(/^Measure a distance.*Only you see it/);
    expect(about('template')).toMatch(/^Mark an area.*Everyone sees it/);
  });

  it('moves what does not fit into More tools, and keeps the tool in use in the bar', () => {
    const { root, toolbar, calls, button, entries } = setup(190);
    toolbar.fit();
    const shown = (control: string): boolean => !root.querySelector<HTMLElement>(`[data-control="${control}"]`)!.hidden;
    expect(['move', 'measure', 'template', 'dice'].map(shown)).toEqual([true, true, false, false]);
    expect(button('More tools').closest<HTMLElement>('.toolbar-more')!.hidden).toBe(false);
    const more = entries('.toolbar-more').filter((entry) => !entry.hidden);
    expect(more.map((entry) => entry.textContent)).toEqual(['Template', 'Dice']);
    button('More tools').click();
    more[1]!.click();
    expect(calls).toEqual(['dice']);
    toolbar.update({ tool: 'template' });
    expect(shown('template')).toBe(true);
  });

  it('does not fit while the table is hidden, and fits once it has a width', () => {
    let available = 0;
    document.body.innerHTML = '<section><nav id="toolbar"></nav></section>';
    const root = document.getElementById('toolbar')!;
    const toolbar = new PageToolbar({
      root, onTool: () => {}, onShape: () => {}, onLaserColor: () => {}, onDice: () => {},
      measure: (element) => (element.dataset.control === 'measure' || element.dataset.control === 'move' ? 56 : 36),
      layout: () => ({ available, chrome: 19, gap: 8, overflowButtonWidth: 36 }),
    });
    toolbar.fit();
    expect(root.querySelectorAll('.toolbar-item[hidden]:not(.toolbar-more)').length).toBe(0);
    available = 190;
    toolbar.fit();
    expect(root.querySelectorAll('.toolbar-item[hidden]:not(.toolbar-more)').length).toBe(2);
  });

  it('closes an open menu on Escape before the rest of the page hears it', () => {
    const { root, button } = setup();
    const heard: string[] = [];
    document.addEventListener('keydown', () => heard.push('page'));
    button('Measure options').click();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(button('Measure options').getAttribute('aria-expanded')).toBe('false');
    expect(heard).toEqual([]);
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(heard).toEqual(['page']);
  });
});

describe('menus on a small screen', () => {
  const PHONE = { left: 0, right: 390, top: 0, bottom: 844 };
  /** A menu whose button's box and own box are given, as the browser would lay them out. */
  const placed = (box: { left: number; top: number; width: number; height: number }, anchorTop: number) => {
    const item = document.createElement('div');
    const menu = document.createElement('div');
    item.append(menu);
    const rect = (left: number, top: number, width: number, height: number) =>
      ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
    item.getBoundingClientRect = () => rect(80, anchorTop, 64, 44);
    menu.getBoundingClientRect = () => rect(box.left, box.top, box.width, box.height);
    return menu;
  };
  it('stands on the screen itself, over its button, where the bar is a row that scrolls', () => {
    const menu = placed({ left: 12, top: 500, width: 248, height: 270 }, 782);
    const bar = document.createElement('nav');
    bar.className = 'toolbar is-row';
    bar.append(menu.parentElement!);
    bar.getBoundingClientRect = () => ({ left: 12, top: 770, right: 300, bottom: 833, width: 288, height: 63 }) as DOMRect;
    const at = (): string[] => ['--menu-left', '--menu-bottom', '--menu-shift', '--menu-room'].map((name) => menu.style.getPropertyValue(name));
    keepMenuInside(menu, PHONE);
    expect(at()).toEqual(['80px', `${window.innerHeight - 770 + 12}px`, '', '']);
    // One at the row's far end is moved in.
    menu.parentElement!.getBoundingClientRect = () => ({ left: 260, top: 782, width: 64, height: 44 }) as DOMRect;
    keepMenuInside(menu, PHONE);
    expect(at()[0]).toBe(`${PHONE.right - 12 - 248}px`);
  });

  const shift = (menu: HTMLElement): string => menu.style.getPropertyValue('--menu-shift');
  const room = (menu: HTMLElement): string => menu.style.getPropertyValue('--menu-room');

  it('moves a menu that runs off the left side in, 12 px from the edge', () => {
    const menu = placed({ left: -104, top: 500, width: 248, height: 270 }, 782);
    keepMenuInside(menu, PHONE);
    expect(shift(menu)).toBe('116px');
    expect(room(menu)).toBe('');
  });

  it('moves one that runs off the right side in, and leaves one that fits alone', () => {
    const off = placed({ left: 200, top: 500, width: 220, height: 200 }, 782);
    keepMenuInside(off, PHONE);
    expect(shift(off)).toBe('-42px');
    const fits = placed({ left: 100, top: 500, width: 220, height: 200 }, 782);
    fits.style.setProperty('--menu-shift', '40px');
    keepMenuInside(fits, PHONE);
    expect(shift(fits)).toBe('');
  });

  it('keeps the left edge of one wider than the screen in sight, and lets one too tall scroll', () => {
    const wide = placed({ left: -200, top: 500, width: 500, height: 200 }, 782);
    keepMenuInside(wide, PHONE);
    expect(shift(wide)).toBe('212px');
    // A phone on its side: 270 px of menu above a bar that leaves 240.
    const tall = placed({ left: 100, top: -18, width: 248, height: 270 }, 264);
    keepMenuInside(tall, { left: 0, right: 844, top: 0, bottom: 390 });
    expect(room(tall)).toBe('240px');
  });
});
