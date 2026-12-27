// online-client/musicView.mts
/**
 * The GM's music on the page: a button that comes with the first music, and behind it how loud. At nothing the GM is
 * asked to send none, which spares the line.
 */
import { toolIconUrl, type ToolIconName } from '../src/app/online/page/toolIcons';
import { DEFAULT_MUSIC_VOLUME } from '../src/app/online/page/musicVolumeStore';
import { iconElement, setIcon } from './icons.mts';
import { barSlider, showFill } from './slider.mts';
import { MusicPlayer, playsMusic } from './musicPlayer.mts';

const NOT_HERE = 'This browser cannot play the GM’s music. An update, Chrome or Firefox can.';
const HELD = 'Tap anywhere to hear the music.';

interface Player { readonly held: boolean; receive(data: unknown): void; wake(): void; setVolume(volume: number): void; end(): void }

export interface MusicViewOptions {
  button: HTMLButtonElement;
  panel: HTMLElement;
  volume: number;
  onVolume(volume: number): void;
  /** Asks the GM to send the music, or to stop. */
  ask(on: boolean): void;
  /** Given by tests. */
  player?: (volume: number, onState: () => void) => Player;
  plays?: () => Promise<boolean>;
}

export class MusicView {
  private readonly player: Player;
  private readonly slider = document.createElement('input');
  private readonly mute = document.createElement('button');
  private readonly note = document.createElement('p');
  private volume: number;
  /** What the mute button goes back to. */
  private last: number;
  private plays: boolean | null = null;
  private on = false;

  constructor(private readonly options: MusicViewOptions) {
    const { button, panel } = options;
    this.volume = options.volume;
    this.last = options.volume || DEFAULT_MUSIC_VOLUME;
    this.player = (options.player ?? ((volume, onState) => new MusicPlayer(volume, onState)))(options.volume, () => this.show());
    button.append(iconElement(toolIconUrl('volume-2')));
    Object.assign(this.slider, { type: 'range', min: '0', max: '100', step: '5' });
    this.slider.setAttribute('aria-label', 'Music volume');
    barSlider(this.slider);
    this.mute.type = 'button';
    this.mute.className = 'icon-button';
    this.mute.append(iconElement(toolIconUrl('volume-2')));
    this.note.className = 'music-note';
    this.note.setAttribute('role', 'status');
    const row = document.createElement('div');
    row.className = 'music-row';
    row.append(this.mute, this.slider);
    panel.append(row, this.note);
    button.addEventListener('click', () => this.setOpen(panel.hidden));
    this.slider.addEventListener('input', () => this.setVolume(Number(this.slider.value)));
    this.mute.addEventListener('click', () => this.setVolume(this.volume === 0 ? this.last : 0));
    // Sound may only start in the moment of a click or a key: any will do.
    for (const kind of ['pointerup', 'touchend', 'click', 'keydown'] as const) document.addEventListener(kind, () => this.player.wake(), { capture: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.player.wake(); });
    document.addEventListener('pointerdown', (event) => {
      if (!panel.hidden && event.target instanceof Node && !panel.contains(event.target) && !button.contains(event.target)) this.setOpen(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || panel.hidden) return;
      this.setOpen(false);
      button.focus();
    });
    this.show();
    void (options.plays ?? playsMusic)().then((plays) => {
      this.plays = plays;
      this.show();
      if (plays && this.volume > 0) options.ask(true);
    });
  }

  /** The GM's music plays now, or no longer. */
  playing(now: boolean): void {
    this.on = now;
    if (now) this.options.button.hidden = false;
    else this.player.end();
    this.show();
  }

  receive(data: unknown): void {
    if (this.on) this.player.receive(data);
  }

  /** The session is over. */
  close(): void {
    this.player.end();
    this.setOpen(false);
    this.options.button.hidden = true;
  }

  private setVolume(volume: number): void {
    const before = this.volume;
    this.volume = volume;
    if (volume > 0) this.last = volume;
    this.player.setVolume(volume);
    if (this.plays && (before === 0) !== (volume === 0)) this.options.ask(volume > 0);
    this.options.onVolume(volume);
    this.show();
  }

  private setOpen(open: boolean): void {
    this.options.panel.hidden = !open;
    this.options.button.setAttribute('aria-expanded', String(open));
  }

  private show(): void {
    const { button } = this.options;
    const held = this.volume > 0 && this.player.held;
    const icon: ToolIconName = this.volume === 0 || this.plays === false || held ? 'volume-x' : 'volume-2';
    setIcon(button, toolIconUrl(icon));
    setIcon(this.mute, toolIconUrl(this.volume === 0 ? 'volume-x' : 'volume-2'));
    this.mute.setAttribute('aria-label', this.volume === 0 ? 'Turn the music on' : 'Turn the music off');
    this.slider.value = String(this.volume);
    showFill(this.slider);
    this.slider.disabled = this.plays === false;
    this.mute.disabled = this.plays === false;
    button.classList.toggle('has-offer', held);
    button.setAttribute('aria-label', held ? `Music. ${HELD}` : 'Music');
    this.note.textContent = this.plays === false ? NOT_HERE : held ? HELD : '';
    this.note.hidden = this.note.textContent === '';
  }
}
