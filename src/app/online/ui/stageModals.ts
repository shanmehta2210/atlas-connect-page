/**
 * The GM's small windows for what goes over the players' map (`stage.ts`): a scene picture with its name, mood and
 * weather, whoever stands in it, an entrance, and a title card. Enter sends all but the title card, whose text has lines.
 */
import { Modal, Setting, type App, type DropdownComponent } from 'obsidian';
import { ATLAS_NATIVE_MODAL_CLASSES } from '../../ui/nativeModal';
import { bossMood, type AtlasMood, type AtlasMoods } from '../../../connect/atlasMoods';
import { BOARD_WEATHER_KINDS, type BoardWeather, type BoardWeatherKind } from '../scene/boardTypes';
import { SCENE_LIMITS } from '../scene/sceneLimits';
import type { EntranceAsked, PersonAsked, PictureLook, Stage } from '../stage';
import { ENTRANCE_LABEL, TITLE_CARD_LABEL, WEATHER_NAMES } from './onlineCopy';

/** How long the players' pages wait with an entrance that begins with music: they hear the GM's Atlas about this much later. */
export const MUSIC_LEAD_MS = 2_000;

abstract class StageModal extends Modal {
  constructor(app: App, private readonly heading: string) {
    super(app);
    this.modalEl.addClasses([...ATLAS_NATIVE_MODAL_CLASSES, 'atlas-connect-session-modal']);
  }

  onOpen(): void {
    this.titleEl.setText(this.heading);
    this.fill();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  protected abstract fill(): void;
  protected abstract send(): void;

  protected line(name: string, about: string, value: string, set: (value: string) => void, first = false): void {
    new Setting(this.contentEl).setName(name).setDesc(about).addText((text) => {
      text.setValue(value).onChange(set);
      text.inputEl.maxLength = SCENE_LIMITS.stageText;
      text.inputEl.setAttribute('aria-label', name);
      text.inputEl.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        this.send();
      });
      if (first) window.setTimeout(() => { text.inputEl.focus(); text.inputEl.select(); }, 0);
    });
  }

  protected sendButton(text: string): void {
    new Setting(this.contentEl).addButton((button) => button.setButtonText(text).setCta().onClick(() => this.send()));
  }
}

const NO_MOOD = '';
const NO_WEATHER = 'none';
const CALM: Omit<BoardWeather, 'kind'> = { direction: 135, speed: 0.3, density: 0.5 };

class SceneModal extends StageModal {
  private title: string;
  private mood: string;
  private kind: BoardWeatherKind | null;
  private density: number;

  constructor(app: App, look: PictureLook, private readonly moods: readonly AtlasMood[], private readonly done: (look: PictureLook) => void) {
    super(app, 'Show a scene');
    this.title = look.title;
    // A mood that is gone starts nothing.
    this.mood = moods.some(({ id }) => id === look.mood) ? look.mood! : NO_MOOD;
    this.kind = look.weather?.kind ?? null;
    this.density = look.weather?.density ?? CALM.density;
  }

  protected fill(): void {
    this.line('Name of the place', 'Players read it as the picture comes up. Leave it empty for none.', this.title, (value) => { this.title = value; }, true);
    if (this.moods.length > 0) {
      new Setting(this.contentEl).setName('Mood').setDesc("One of Atlas's moods, started with the picture. Remembered for it.").addDropdown((choice) => {
        choice.addOption(NO_MOOD, 'Leave the music as it is');
        for (const { id, name } of this.moods) choice.addOption(id, name);
        choice.setValue(this.mood).onChange((value) => { this.mood = value; });
        choice.selectEl.setAttribute('aria-label', 'Mood');
      });
    }
    new Setting(this.contentEl).setName('Weather').setDesc('Moves over the picture. The slider says how much of it.')
      .addSlider((slider) => slider.setLimits(5, 100, 5).setValue(Math.round(this.density * 100)).onChange((value) => { this.density = value / 100; }))
      .addDropdown((choice) => {
        choice.addOption(NO_WEATHER, 'None');
        for (const kind of BOARD_WEATHER_KINDS) choice.addOption(kind, WEATHER_NAMES[kind]);
        choice.setValue(this.kind ?? NO_WEATHER).onChange((value) => { this.kind = BOARD_WEATHER_KINDS.find((kind) => kind === value) ?? null; });
        choice.selectEl.setAttribute('aria-label', 'Weather');
      });
    this.sendButton('Show players');
  }

  protected send(): void {
    this.close();
    this.done({ title: this.title, ...(this.mood ? { mood: this.mood } : {}), ...(this.kind ? { weather: { ...CALM, kind: this.kind, density: this.density } } : {}) });
  }
}

/** Asks how a picture is shown: its place's name, and the mood and weather it comes with. */
export async function askScene(app: App, look: PictureLook, moods: AtlasMoods, show: (look: PictureLook) => void): Promise<void> {
  new SceneModal(app, look, await moods.list().catch(() => []), show).open();
}

class PersonModal extends StageModal {
  private name: string;

  constructor(app: App, private readonly from: Pick<PersonAsked, 'path' | 'name'>, private readonly done: (asked: PersonAsked) => void) {
    super(app, 'Show someone in the scene');
    this.name = from.name;
  }

  protected fill(): void {
    this.line('Name', 'Players read it under the portrait. Leave it empty, and they read "???".', this.name, (value) => { this.name = value; }, true);
    this.sendButton('Show players');
  }

  protected send(): void {
    this.close();
    this.done({ path: this.from.path, name: this.name, ring: PLAIN_RING, known: this.name.trim() !== '' });
  }
}

/** The ring of someone who is a picture and no token. */
const PLAIN_RING = '#c8b68a';

/** Asks what someone from a picture is called; without a name players read "???". */
export function askPerson(app: App, from: Pick<PersonAsked, 'path' | 'name'>, show: (asked: PersonAsked) => void): void {
  new PersonModal(app, from, show).open();
}

class EntranceModal extends StageModal {
  private name: string;
  private text = '';
  private loud = true;

  constructor(app: App, private readonly from: EntranceAsked, private readonly boss: AtlasMood | undefined, private readonly done: (asked: EntranceAsked, music: boolean) => void) {
    super(app, ENTRANCE_LABEL.replace('…', ''));
    this.name = from.name;
  }

  protected fill(): void {
    this.line('Name', 'Players read it in large letters. Leave it empty to show only the picture.', this.name, (value) => { this.name = value; }, true);
    this.line('Line under it', 'For a title or a warning. Can stay empty.', '', (value) => { this.text = value; });
    if (this.boss) {
      new Setting(this.contentEl).setName('Boss music').setDesc(`Starts a track of your mood "${this.boss.name}", by chance.`)
        .addToggle((toggle) => toggle.setValue(this.loud).onChange((value) => { this.loud = value; }));
    }
    this.sendButton('Show players');
  }

  protected send(): void {
    this.close();
    this.done({ ...this.from, name: this.name, line: this.text }, this.boss !== undefined && this.loud);
  }
}

/** Asks how someone enters: the name is the token's until the GM changes it. The mood called "Boss" begins with it, where there is one. */
export async function askEntrance(app: App, from: EntranceAsked, moods: AtlasMoods, enter: (asked: EntranceAsked) => void): Promise<void> {
  const boss = bossMood(await moods.list().catch(() => []));
  new EntranceModal(app, from, boss, (asked, music) => {
    const playing = music && boss !== undefined && moods.play(boss.id);
    enter(playing ? { ...asked, after: MUSIC_LEAD_MS } : asked);
  }).open();
}

const NEW_CARD = '';

class TitleCardModal extends StageModal {
  private text = '';
  private stays = false;
  /** The kept card this one was made from. */
  private from: string | undefined;
  private choice: DropdownComponent | null = null;

  constructor(app: App, private readonly stage: Stage, private readonly hosting: () => boolean) {
    super(app, TITLE_CARD_LABEL.replace('…', ''));
  }

  protected fill(): void {
    const { contentEl, stage } = this;
    const area = contentEl.createEl('textarea', { cls: 'atlas-connect-title-card', attr: { rows: '7', 'aria-label': 'Lines of the title card' } });
    area.placeholder = 'One line after another comes up on black while you speak.\n\nAn empty line starts a new screen.';
    area.addEventListener('input', () => { this.text = area.value; });
    const drop = contentEl.createDiv();
    const list = (): void => {
      drop.empty();
      const kept = stage.keptCards();
      if (kept.length === 0) return;
      new Setting(drop).setName('Kept').setDesc('Title cards you kept for later.').addDropdown((choice) => {
        this.choice = choice;
        choice.addOption(NEW_CARD, 'A new one');
        for (const [index, card] of kept.entries()) choice.addOption(String(index), card.split('\n')[0]!.slice(0, 60));
        choice.setValue(this.from === undefined ? NEW_CARD : String(kept.indexOf(this.from)));
        choice.selectEl.setAttribute('aria-label', 'Kept title cards');
        choice.onChange((value) => {
          this.from = value === NEW_CARD ? undefined : kept[Number(value)];
          this.text = area.value = this.from ?? '';
        });
      }).addExtraButton((button) => button.setIcon('trash-2').setTooltip('Delete the kept card chosen').onClick(() => {
        if (this.from === undefined) return;
        stage.dropCards(this.from);
        this.from = undefined;
        list();
      }));
    };
    list();
    new Setting(contentEl).setName('Stay on the last screen').setDesc('Until you take it away. Otherwise the table comes back by itself after the last line.')
      .addToggle((toggle) => toggle.setValue(this.stays).onChange((value) => { this.stays = value; }));
    new Setting(contentEl).addButton((button) => button.setButtonText('Keep for later').onClick(() => {
      if (!this.text.trim()) return;
      stage.keepCards(this.text, this.from);
      this.from = this.text.trim();
      list();
    })).addButton((button) => button.setButtonText('Show players').setCta().setDisabled(!this.hosting()).onClick(() => this.send()));
    window.setTimeout(() => area.focus(), 0);
  }

  protected send(): void {
    if (this.hosting() && this.stage.showCards(this.text, this.stays)) this.close();
  }
}

/** The window title cards are written in, kept, and shown from. Outside a session they can only be kept. */
export function openTitleCard(app: App, stage: Stage, hosting: () => boolean): void {
  new TitleCardModal(app, stage, hosting).open();
}
