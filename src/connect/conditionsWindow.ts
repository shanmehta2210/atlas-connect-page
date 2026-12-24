/**
 * The GM's way to what conditions do: a window with every condition of the "Conditions" note, opened by a command and from a token's own menu, where it
 * lists the conditions the token has.
 */
import { Modal, type App, type Plugin } from 'obsidian';
import type { AtlasExtension, Disposer, MenuItem, TokenMenuContext } from '@atlas-vtt/api-types';
import { ATLAS_NATIVE_MODAL_CLASSES } from '../app/ui/nativeModal';
import { CONDITIONS_NOTE, type ConditionText, type ConditionTexts } from './conditionTexts';

export const CONDITIONS_LABEL = 'What conditions do';

export class ConditionsModal extends Modal {
  constructor(app: App, private readonly texts: ConditionTexts, private readonly only: readonly string[] | null) {
    super(app);
    this.modalEl.addClasses([...ATLAS_NATIVE_MODAL_CLASSES, 'atlas-connect-session-modal']);
  }

  onOpen(): void {
    this.titleEl.setText(CONDITIONS_LABEL);
    const el = this.contentEl;
    const note = this.texts.note();
    const shown: ConditionText[] = this.only ? this.only.map((name) => ({ name, text: this.texts.of(name) ?? 'The note says nothing of it yet.' })) : this.texts.all();
    if (shown.length === 0) {
      el.createEl('p', { text: `Write a note named "${CONDITIONS_NOTE}", with a heading per condition and what it does under it. Players read it by tapping a condition.` });
    }
    const list = el.createEl('dl', { cls: 'atlas-connect-conditions' });
    for (const { name, text } of shown) {
      list.createEl('dt', { text: name });
      list.createEl('dd', { text });
    }
    if (!note) return;
    const footer = el.createDiv({ cls: 'atlas-connect-session-modal__footer' });
    footer.createEl('button', { text: 'Open the note' }).addEventListener('click', () => {
      this.close();
      void this.app.workspace.getLeaf('tab').openFile(note);
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** The names of the conditions a token has, as its collection defines them. */
function conditionsOf(atlas: Pick<AtlasExtension, 'views' | 'rules'>, ctx: TokenMenuContext): string[] {
  const scene = atlas.views.snapshot(ctx.viewId);
  const token = scene?.objects.tokens[ctx.tokenId] as { conditions?: unknown } | undefined;
  const ids: unknown[] = Array.isArray(token?.conditions) ? token.conditions : [];
  return atlas.rules.forMap(scene?.mapPath || null).conditions.filter(({ id }) => ids.includes(id)).map(({ name }) => name);
}

/** The command, and the token menu's entry for a token that has conditions; the returned stop takes them off. */
export function registerConditions(
  plugin: Pick<Plugin, 'app' | 'addCommand' | 'removeCommand'>, atlas: Pick<AtlasExtension, 'views' | 'rules'> & Partial<Pick<AtlasExtension, 'ui'>>, texts: ConditionTexts,
): Disposer {
  const open = (only: readonly string[] | null): void => { new ConditionsModal(plugin.app, texts, only).open(); };
  plugin.addCommand({ id: 'conditions', name: CONDITIONS_LABEL, callback: () => open(null) });
  const stopMenu = atlas.ui?.addTokenMenuItems((ctx): MenuItem[] => {
    if (ctx.isPlayerView || ctx.kind !== 'map' || ctx.tokenKind !== 'character') return [];
    const names = conditionsOf(atlas, ctx);
    return names.length > 0 ? [{ label: names.length === 1 ? `What ${names[0]} does` : 'What its conditions do', icon: 'book-open', onClick: () => open(names) }] : [];
  });
  return () => {
    stopMenu?.();
    plugin.removeCommand('conditions');
  };
}
