/** The GM's two small windows for what goes over the players' map (`stage.ts`): the name of a place, and an entrance. Enter sends either. */
import { Modal, Setting, type App } from 'obsidian';
import { ATLAS_NATIVE_MODAL_CLASSES } from '../../ui/nativeModal';
import type { EntranceAsked } from '../stage';
import { SCENE_LIMITS } from '../scene/sceneLimits';
import { ENTRANCE_LABEL } from './onlineCopy';

interface Line { label: string; about: string; value: string }

/** A window with a few lines of text and one button that sends them. */
class LinesModal extends Modal {
  private readonly values: string[];

  constructor(app: App, private readonly asked: { title: string; lines: readonly Line[]; send: string }, private readonly done: (values: readonly string[]) => void) {
    super(app);
    this.values = asked.lines.map(({ value }) => value);
    this.modalEl.addClasses([...ATLAS_NATIVE_MODAL_CLASSES, 'atlas-connect-session-modal']);
  }

  onOpen(): void {
    this.titleEl.setText(this.asked.title);
    this.asked.lines.forEach(({ label, about, value }, index) => {
      new Setting(this.contentEl).setName(label).setDesc(about).addText((text) => {
        text.setValue(value).onChange((next) => { this.values[index] = next; });
        text.inputEl.maxLength = SCENE_LIMITS.stageText;
        text.inputEl.setAttribute('aria-label', label);
        text.inputEl.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter' || event.isComposing) return;
          event.preventDefault();
          this.send();
        });
        if (index === 0) window.setTimeout(() => { text.inputEl.focus(); text.inputEl.select(); }, 0);
      });
    });
    new Setting(this.contentEl).addButton((button) => button.setButtonText(this.asked.send).setCta().onClick(() => this.send()));
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private send(): void {
    this.close();
    this.done(this.values);
  }
}

/** Asks what the picture's place is called; `show` gets the name, empty for none. */
export function askPlaceName(app: App, name: string, show: (title: string) => void): void {
  new LinesModal(app, {
    title: 'Show a scene', send: 'Show players',
    lines: [{ label: 'Name of the place', about: 'Players read it as the picture comes up. Leave it empty for none.', value: name }],
  }, ([title = '']) => show(title)).open();
}

/** Asks how someone enters: the name is the token's until the GM changes it. */
export function askEntrance(app: App, from: EntranceAsked, enter: (asked: EntranceAsked) => void): void {
  new LinesModal(app, {
    title: ENTRANCE_LABEL.replace('…', ''), send: 'Show players',
    lines: [
      { label: 'Name', about: 'Players read it in large letters. Leave it empty to show only the picture.', value: from.name },
      { label: 'Line under it', about: 'For a title or a warning. Can stay empty.', value: '' },
    ],
  }, ([name = '', line = '']) => enter({ ...from, name, line })).open();
}
