import { describe, expect, it, vi } from 'vitest';
import { DiceLookView, inkOn } from '../../../online-client/diceLookView.mts';
import { inLook, readDiceLook } from '../../../src/app/online/diceLook';
import { DICE_LOOK_KEY, loadDiceLook, saveDiceLook } from '../../../src/app/online/page/diceLookStore';
import { decodeControl, encodeControl, PLAYER_MESSAGE_TYPES } from '../../../src/app/online/protocol';
import { HOPE_AND_FEAR, setInLook } from '../../../src/connect/stockDice/playersDice';

const memory = (kept: Record<string, string> = {}) => ({ getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => { kept[key] = value; }, kept });

describe("a player's dice colours", () => {
  it('are read strictly, wherever they come from', () => {
    expect(readDiceLook({ hope: '#112233', fear: 'red', other: 7, more: '#112233' })).toEqual({ hope: '#112233' });
    expect([readDiceLook(null), readDiceLook([])]).toEqual([null, null]);
    const sent = (look: unknown) => decodeControl(JSON.stringify({ v: 1, type: 'dice-look', look }), PLAYER_MESSAGE_TYPES).kind;
    expect([sent({ hope: '#112233' }), sent({}), sent({ hope: 'url(x)' }), sent({ gold: '#112233' }), sent(null)]).toEqual(['message', 'message', 'invalid', 'invalid', 'invalid']);
    expect(decodeControl(encodeControl({ v: 1, type: 'dice-look', look: { fear: '#445566' } })).kind).toBe('message');
  });

  it('stay in the browser, and nothing breaks where that holds something else', () => {
    const store = memory();
    saveDiceLook({ hope: '#112233' }, () => store);
    expect(loadDiceLook(() => store)).toEqual({ hope: '#112233' });
    expect([loadDiceLook(() => memory({ [DICE_LOOK_KEY]: '{' })), loadDiceLook(() => { throw new Error('private'); })]).toEqual([{}, {}]);
  });

  it('colour the Hope and Fear Dice of a set for one roll, never the stored set', () => {
    const set = setInLook({ ...HOPE_AND_FEAR, id: 'mine' }, { hope: '#112233' });
    expect([set.id, set.dice.map((die) => die.colour)]).toEqual(['connect:mine', ['#112233', HOPE_AND_FEAR.dice[1]!.colour]]);
    expect(setInLook(HOPE_AND_FEAR, { other: '#112233' })).toBe(HOPE_AND_FEAR);
    expect(setInLook(HOPE_AND_FEAR, undefined)).toBe(HOPE_AND_FEAR);
    expect(inLook([{ colorName: 'Fear', color: '#000000' }, { value: 3 } as never], { fear: '#445566' })).toEqual([{ colorName: 'Fear', color: '#445566' }, { value: 3 }]);
  });

  it('are picked for one die at a time, and go back to the usual ones', () => {
    const root = document.createElement('div');
    const onChange = vi.fn();
    const view = new DiceLookView(root, { fear: '#1d4ed8' }, onChange);
    const named = (name: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((button) => (button.getAttribute('aria-label') ?? button.textContent) === name)!;
    named('Teal').click();
    expect(onChange).toHaveBeenLastCalledWith({ fear: '#1d4ed8', hope: '#0891b2' });
    expect([named('Teal').getAttribute('aria-pressed'), named('Blue').getAttribute('aria-pressed')]).toEqual(['true', 'false']);
    named('Fear').click();
    expect(named('Blue').getAttribute('aria-pressed')).toBe('true');
    named('Others').click();
    const own = root.querySelector('input')!;
    own.value = '#123456';
    own.dispatchEvent(new Event('change'));
    expect(view.value).toEqual({ fear: '#1d4ed8', hope: '#0891b2', other: '#123456' });
    named('Back to the usual colours').click();
    expect([onChange.mock.lastCall, named('Back to the usual colours').hidden]).toEqual([[{}], true]);
    expect([inkOn('#f5f1e6'), inkOn('#1f1e21')]).toEqual(['#111111', '#ffffff']);
  });
});
