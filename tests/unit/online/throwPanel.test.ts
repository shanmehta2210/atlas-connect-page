import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { diceThrows } from '../../../online-client/dice3d/diceThrows.mts';
import { LEAVE_MS, LINGER_MS, ThrowPanel, TICK_DELAY_MS, type PageThrow } from '../../../online-client/dice3d/throwPanel.mts';
import { throwStyle } from '@atlas-vtt/shared/dice3d';
import { sceneFromRolls } from '@atlas-vtt/shared/dice3d';
import { borrowStage, releaseStagePools } from '@atlas-vtt/shared/dice3d';
import type { DiceRollResult } from '@atlas-vtt/shared/rules';

const result: DiceRollResult = {
  id: 'roll_1', timestamp: 0, formula: '1d20 + 2', rolls: [{ die: 'd20', value: 20, max: 20 }], modifiers: 2, total: 22, crit: 'high',
};
const roll = (reduced: boolean): PageThrow => ({ result, scene: sceneFromRolls(result.rolls)!, style: throwStyle('full'), reduced });

describe("the join page's thrown roll", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    releaseStagePools();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('throws nothing without WebGL, so the page shows the result card', () => {
    expect(diceThrows.throwRoll(document.body, roll(false))).toBe(false);
    expect(document.querySelector('.dice-throw')).toBeNull();
  });

  it('shows the formula, then the dice, then the total with its breakdown, marks the crit, and leaves', () => {
    const gone = vi.fn();
    const lease = { canvas: document.createElement('canvas'), renderer: null };
    new ThrowPanel(document.body, lease, roll(true), gone);
    const panel = document.querySelector('.dice-throw')!;
    expect(panel.contains(lease.canvas)).toBe(true);
    // Reduced motion: the dice lie at once and the whole number shows.
    expect(panel.className).toContain('is-crit-success');
    expect(panel.querySelector('.dice-throw-total')?.textContent).toBe('22');
    expect(panel.querySelector('.dice-throw-breakdown')?.textContent).toBe('20 + 2');
    vi.advanceTimersByTime(LINGER_MS);
    expect(gone).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.dice-throw')).toBeNull();
  });

  it('counts the modifier in a beat after the dice, and a tap on the landed roll hides it', () => {
    const gone = vi.fn();
    const panel = new ThrowPanel(document.body, { canvas: document.createElement('canvas'), renderer: null }, roll(false), gone);
    const root = document.querySelector<HTMLElement>('.dice-throw')!;
    expect(root.querySelector('.dice-throw-formula')?.textContent).toBe('1d20 + 2');
    // The first tap skips the flight; the dice land on the next frame.
    root.click();
    vi.advanceTimersByTime(50);
    expect(root.querySelector('.dice-throw-total')?.textContent).toBe('20');
    vi.advanceTimersByTime(TICK_DELAY_MS);
    expect(root.querySelector('.dice-throw-total')?.textContent).toBe('22');
    root.click();
    expect(gone).toHaveBeenCalledTimes(1);
    expect(root.className).toContain('is-leaving');
    vi.advanceTimersByTime(LEAVE_MS);
    expect(document.querySelector('.dice-throw')).toBeNull();
    panel.dismiss();
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it("sets the stage's bodies, measures it, draws the dice, and returns the canvas to the pool", () => {
    const renderer = {
      stage: vi.fn(() => [4, 3] as const), setView: vi.fn(), setPlan: vi.fn(), render: vi.fn(), isStill: vi.fn(() => true), reset: vi.fn(),
    };
    // A stage of the page's pool, with a stand-in renderer: jsdom has no WebGL.
    const lease = { ...borrowStage(document), renderer: renderer as never };
    const panel = new ThrowPanel(document.body, lease, roll(true), () => {});
    expect(renderer.setPlan).toHaveBeenCalledWith([20], { tints: [undefined] });
    expect(renderer.setView).toHaveBeenCalled();
    expect(renderer.render).toHaveBeenCalledWith(expect.any(Array), 0, 'high');
    panel.dismiss();
    expect(renderer.reset).toHaveBeenCalled();
    expect(lease.canvas.isConnected).toBe(false);
  });

  it('paints each die in the colour the GM\'s dice set gives it, and says what a duality roll came with', () => {
    const renderer = {
      stage: vi.fn(() => [4, 3] as const), setView: vi.fn(), setPlan: vi.fn(), render: vi.fn(), isStill: vi.fn(() => true), reset: vi.fn(),
    };
    const duality: DiceRollResult = {
      id: 'roll_2', timestamp: 0, formula: '2d12 + 1', modifiers: 1, total: 11,
      rolls: [
        { die: 'd12', value: 3, max: 12, color: '#ca8a04', colorName: 'Hope' },
        { die: 'd12', value: 7, max: 12, color: '#1f1e21', colorName: 'Fear' },
      ],
    };
    const lease = { ...borrowStage(document), renderer: renderer as never };
    const panel = new ThrowPanel(document.body, lease, { result: duality, scene: sceneFromRolls(duality.rolls)!, style: throwStyle('full'), reduced: true }, () => {});
    expect(renderer.setPlan).toHaveBeenCalledWith([12, 12], { tints: ['#ca8a04', '#1f1e21'] });
    const outcome = document.querySelector('.dice-throw .duality-outcome')!;
    expect(outcome.textContent).toBe('with Fear');
    expect(outcome.classList.contains('is-fear')).toBe(true);
    expect(document.querySelector('.dice-throw-stage')?.getAttribute('aria-label')).toBe('Rolled 11, with Fear');
    panel.dismiss();
  });

  // The page shows a refused move, another player's roll and your own throw at the top of the map:
  // one column, so none covers another (`.top-stack` in style.css).
  it("stacks the turn and move notices, the 3D board's notice, the roll toast and your throw under one another at the top of the map", () => {
    const page = new DOMParser().parseFromString(readFileSync(join(process.cwd(), 'online-client/index.html'), 'utf8'), 'text/html');
    const stack = page.querySelector('.top-stack');
    expect([...stack!.querySelectorAll('[id]')].map((child) => child.id)).toEqual(['turn-notice', 'move-notice', 'board-notice', 'dice-toast', 'dice-throws']);
    const css = readFileSync(join(process.cwd(), 'online-client/style.css'), 'utf8');
    expect(css).toMatch(/\.top-stack \{[^}]*flex-direction: column/);
    expect(css).not.toMatch(/\.(move-notice|dice-toast|dice-throws) \{[^}]*grid-row/);
  });
});
