/** The window of the check before a session (`sessionCheck.ts`): its command, and what it reads of this vault and this Atlas. */
import { Modal, requestUrl, setIcon, TFile, type App, type Plugin } from 'obsidian';
import type { AtlasExtension, Disposer } from '@atlas-vtt/api-types';
import type { OnlineSettings } from '../app/online/onlineSettings';
import { CHECK_SESSION_LABEL } from '../app/online/ui/onlineCopy';
import { sessionCheck } from '../app/online/ui/sessionCheckSlot';
import { ATLAS_NATIVE_MODAL_CLASSES } from '../app/ui/nativeModal';
import { linkedCreatures, notePath } from '../../packages/atlas-host/src/sheets/linkedCreature';
import { checkedText, checkSession, findsAddress, type CheckDeps, type CheckedHero, type CheckLine, type CheckMark } from './sessionCheck';
import { campaignsIn, LAST_CAMPAIGN, NO_CAMPAIGN } from './stockCampaign';
import { canOpenDoor } from './door/openDoor';
import type { StockFear } from './stockFear';

type Rec = Record<string, unknown>;
const isRec = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);

const LIBRARY_TOKEN = /^atlas-vtt\/collections\/[^/]+\/tokens\/[^/]+\.json$/;

/** The library's tokens marked as player characters, and what of each one's sheet is missing. */
export async function heroesIn(app: App): Promise<CheckedHero[]> {
  const linked = linkedCreatures(app);
  const read = await Promise.all(app.vault.getFiles().filter((file) => LIBRARY_TOKEN.test(file.path)).map(async (file): Promise<CheckedHero[]> => {
    let token: unknown;
    try {
      const text = await app.vault.cachedRead(file);
      // A library has hundreds of tokens: only a hero's file is read as JSON.
      if (!/"playerCharacter"\s*:\s*true/.test(text)) return [];
      const stored: unknown = JSON.parse(text);
      token = isRec(stored) && isRec(stored.atlasRecord) ? stored.atlasRecord : stored;
    } catch {
      return [];
    }
    if (!isRec(token)) return [];
    const name = typeof token.name === 'string' && token.name.trim() ? token.name.trim() : file.basename;
    const path = typeof token.statblockPath === 'string' ? notePath(token.statblockPath) : '';
    if (!path) return [{ name, missing: 'link' }];
    const note = app.vault.getAbstractFileByPath(path);
    if (!(note instanceof TFile)) return [{ name, missing: 'note' }];
    await linked.templates.whenRead();
    const templated = linked.templated(path);
    return [{ name: note.basename, missing: templated && !templated.template ? 'template' : null }];
  }));
  return read.flat().sort((a, b) => a.name.localeCompare(b.name));
}

/** What a stock Atlas's stand-in has beside the API: the dice players roll, and the GM's Fear. */
type StockExtras = { fear?: StockFear; rules?: { playersDice?(mapPath: string | null): unknown } };

export interface SessionCheckDeps {
  settings: () => OnlineSettings;
  atlas: Pick<AtlasExtension, 'views'>;
  atlasVersion: () => string | null;
}

export function checkDeps(app: App, { settings, atlas, atlasVersion }: SessionCheckDeps): CheckDeps {
  const stock = atlas as unknown as StockExtras;
  return {
    settings: settings(), atlasVersion: atlasVersion(),
    read: async (url) => {
      // Never one kept from before: the page may just have been published.
      const fresh = `${url}${url.includes('?') ? '&' : '?'}check=${Date.now()}`;
      const { status, text } = await requestUrl({ url: fresh, throw: false });
      return { status, text };
    },
    address: () => findsAddress(),
    tunnel: () => canOpenDoor(),
    map: () => {
      const view = atlas.views.active();
      const path = view?.mapPath;
      if (!view || typeof path !== 'string' || !path) return null;
      const duality = Boolean(stock.rules?.playersDice?.(path));
      const fear = stock.fear?.has?.(view.viewId) ?? false;
      const tab = view.tabs.find(({ tabId }) => tabId === view.activeTabId);
      return { name: tab?.name || path.split('/').pop()!.replace(/\.[^.]+$/, ''), daggerheart: duality || fear, duality, fear };
    },
    campaign: async () => {
      const { campaign } = settings();
      if (campaign === NO_CAMPAIGN) return null;
      const found = await campaignsIn(app);
      return (campaign === LAST_CAMPAIGN ? found[0] : found.find(({ id }) => id === campaign))?.name ?? null;
    },
    heroes: () => heroesIn(app),
  };
}

const ICONS: Readonly<Record<CheckMark, string>> = { good: 'check', look: 'info', bad: 'x' };
const SAID: Readonly<Record<CheckMark, string>> = { good: 'Fine', look: 'Good to know', bad: 'In the way' };

export class SessionCheckModal extends Modal {
  constructor(app: App, private readonly check: () => Promise<CheckLine[]>) {
    super(app);
    this.modalEl.addClasses([...ATLAS_NATIVE_MODAL_CLASSES, 'atlas-connect-session-modal']);
  }

  onOpen(): void {
    this.titleEl.setText(CHECK_SESSION_LABEL);
    void this.run();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async run(): Promise<void> {
    const el = this.contentEl;
    el.empty();
    const status = el.createEl('p', { cls: 'atlas-connect-session-modal__status', text: 'Checking\u2026', attr: { role: 'status' } });
    const lines = await this.check();
    status.setText(checkedText(lines));
    const list = el.createEl('ul', { cls: 'atlas-connect-check' });
    for (const { mark, text, hint } of lines) {
      const item = list.createEl('li', { cls: `atlas-connect-check__line atlas-connect-check__line--${mark}` });
      const icon = item.createSpan({ cls: 'atlas-connect-check__mark', attr: { role: 'img', 'aria-label': SAID[mark] } });
      setIcon(icon, ICONS[mark]);
      item.createSpan({ text });
      if (hint) item.createSpan({ cls: 'atlas-connect-check__hint', text: hint });
    }
    const footer = el.createDiv({ cls: 'atlas-connect-session-modal__footer' });
    footer.createEl('button', { text: 'Check again' }).addEventListener('click', () => { void this.run(); });
  }
}

/** The command and the buttons that open the check; the returned stop takes them off. */
export function registerSessionCheck(plugin: Pick<Plugin, 'app' | 'addCommand' | 'removeCommand'>, deps: SessionCheckDeps): Disposer {
  const open = (): void => { new SessionCheckModal(plugin.app, () => checkSession(checkDeps(plugin.app, deps))).open(); };
  sessionCheck.open = open;
  plugin.addCommand({ id: 'check-session', name: CHECK_SESSION_LABEL, callback: open });
  return () => {
    if (sessionCheck.open === open) sessionCheck.open = null;
    plugin.removeCommand('check-session');
  };
}
