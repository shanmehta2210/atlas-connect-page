// online-client/slider.mts
/** A slider drawn as a bar that is filled up to its knob (`.bar-slider` in `style.css`), told how far that is. */
export function showFill(slider: HTMLInputElement): void {
  const [least, most, value] = [slider.min, slider.max, slider.value].map(Number) as [number, number, number];
  slider.style.setProperty('--fill', String(most > least ? Math.max(0, Math.min(1, (value - least) / (most - least))) : 0));
}

export function barSlider(slider: HTMLInputElement): void {
  slider.classList.add('bar-slider');
  slider.addEventListener('input', () => showFill(slider));
  showFill(slider);
}
