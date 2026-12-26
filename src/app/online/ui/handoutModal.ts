/** Picks a vault image to show online players (`handouts`): Obsidian's fuzzy picker over the vault's images. */
import { FuzzySuggestModal, type App, type TFile } from 'obsidian';

/** The image types players' pages can show (`ASSET_LIMITS`' formats). */
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'svg']);

/** Atlas's own small copies of its art: never what a GM looks for. */
const THUMBNAILS = 'atlas-vtt/assets/thumbnails/';
const ATLAS_ART = 'atlas-vtt/';

export interface HandoutModalOptions {
  placeholder?: string;
  /** Paths listed first, in this order; then the pictures outside Atlas's own folder, then Atlas's art, without its thumbnails. */
  first?: readonly string[];
}

export class HandoutModal extends FuzzySuggestModal<TFile> {
  constructor(app: App, private readonly pick: (file: TFile) => void, private readonly options: HandoutModalOptions = {}) {
    super(app);
    this.setPlaceholder(options.placeholder ?? 'Pick an image to show your players');
  }

  getItems(): TFile[] {
    const images = this.app.vault.getFiles().filter((file) => IMAGE_EXTENSIONS.has(file.extension.toLowerCase()));
    const { first } = this.options;
    if (!first) return images;
    const rank = (file: TFile): number => {
      const shown = first.indexOf(file.path);
      if (shown >= 0) return shown;
      return first.length + (file.path.startsWith(ATLAS_ART) ? 1 : 0);
    };
    return images.filter((file) => !file.path.startsWith(THUMBNAILS)).map((file) => ({ file, at: rank(file) })).sort((a, b) => a.at - b.at).map(({ file }) => file);
  }

  getItemText(file: TFile): string {
    return file.path;
  }

  onChooseItem(file: TFile): void {
    this.pick(file);
  }
}
