// online-client/textFonts.mts
/** Atlas's own fonts for the GM's map texts: asked for by name as a scene uses them, loaded as they come. */
import type { PlayerScene } from '../src/app/online/scene/sceneTypes';
import { familiesOf, TEXT_FONT_LIMITS, type FontFaceFile } from '../src/app/online/tools/textFonts';

/** An answer this late was lost with its connection, or the GM's window has no such font: asked again, a few times. */
const LATE_MS = 15_000;
const MOST_TRIES = 3;

export class TextFonts {
  private readonly asked = new Map<string, { at: number; tries: number }>();
  private readonly loaded = new Set<string>();
  /** Files taken for each family asked for. */
  private readonly taken = new Map<string, number>();
  arrived = 0;

  constructor(private readonly options: { ask(family: string): boolean; changed(): void; now?: () => number }) {}

  /** Asks for the fonts a scene's texts are written in, as far as they have not come. */
  want(scene: PlayerScene | null): void {
    if (!scene) return;
    const now = this.options.now?.() ?? Date.now();
    for (const family of familiesOf(scene.texts)) {
      const last = this.asked.get(family);
      if (this.loaded.has(family) || (last && (now - last.at < LATE_MS || last.tries >= MOST_TRIES))) continue;
      if (this.options.ask(family)) this.asked.set(family, { at: now, tries: (last?.tries ?? 0) + 1 });
    }
  }

  async take(face: FontFaceFile): Promise<void> {
    // Only what was asked for, and no more of it than a family has.
    const taken = this.taken.get(face.family) ?? 0;
    if (!this.asked.has(face.family) || taken >= TEXT_FONT_LIMITS.faces * MOST_TRIES) return;
    this.taken.set(face.family, taken + 1);
    try {
      const file = Uint8Array.from(atob(face.data), (letter) => letter.charCodeAt(0));
      const font = await new FontFace(face.family, file, { ...(face.weight ? { weight: face.weight } : {}), ...(face.style ? { style: face.style } : {}) }).load();
      document.fonts.add(font);
      this.loaded.add(face.family);
      this.arrived++;
      this.options.changed();
    } catch {
      // Not a font this browser reads: the text stays in its own.
    }
  }
}
