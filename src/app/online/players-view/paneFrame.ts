/**
 * The player page in a frame of the GM's own Obsidian, joined to the session by a message port (`paneLink.ts`). It is
 * the very page players open, so it shows what they see, and it goes over no network but for loading the page.
 */
import { CONNECT_BUILD } from '../pageBuild';
import { isPaneMessage, PANE_HASH, PANE_PORT, PANE_READY, PaneLink } from '../transport/paneLink';
import type { PeerLink } from '../transport/types';

/** How long the page may take to load and say it is there. */
export const PAGE_ANSWER_MS = 15_000;

/** `silent`: the page did not answer: no internet, or one from before it could stand in a pane. */
export type PaneState = 'loading' | 'shown' | 'silent';

export interface PaneFrameOptions {
  /** The player page's address, from the settings. */
  pageUrl: string;
  /** Joins the link to the session, looking as a player or as nobody in particular; false while none runs. */
  watch(link: PeerLink, as: string | null): boolean;
  onState(state: PaneState): void;
}

/** The page's address in the pane; the build in it keeps an older copy in the cache from being taken for it. */
export function paneAddress(pageUrl: string): string {
  const url = new URL(pageUrl);
  url.searchParams.set('build', CONNECT_BUILD);
  url.hash = PANE_HASH;
  return url.href;
}

export class PaneFrame {
  private frame: HTMLIFrameElement | null = null;
  private link: PaneLink | null = null;
  private ready = false;
  private as: string | null = null;
  private timer: number | null = null;
  private win: Window | null = null;

  constructor(private readonly host: HTMLElement, private readonly options: PaneFrameOptions) {
    this.load();
  }

  /** Looks as this player from now on; null: as a player without a hero. */
  lookAs(playerId: string | null): void {
    if (this.as === playerId) return;
    this.as = playerId;
    if (this.ready) this.connect();
  }

  /** Loads the page afresh: asked for, or since the pane moved to another window (which empties a frame). */
  load(): void {
    this.leave();
    this.win = this.host.ownerDocument.defaultView;
    this.win?.addEventListener('message', this.heard);
    this.host.empty();
    // It may run and keep its own settings, and neither open windows nor move Obsidian elsewhere.
    this.frame = this.host.createEl('iframe', { cls: 'atlas-connect-view__frame', attr: { sandbox: 'allow-scripts allow-same-origin', 'aria-label': 'What your players see', src: paneAddress(this.options.pageUrl) } });
    this.options.onState('loading');
    this.timer = window.setTimeout(() => this.options.onState('silent'), PAGE_ANSWER_MS);
  }

  dispose(): void {
    this.leave();
    this.host.empty();
  }

  private readonly heard = (event: MessageEvent): void => {
    if (!this.frame || event.source !== this.frame.contentWindow || event.origin !== new URL(this.options.pageUrl).origin || !isPaneMessage(event.data, PANE_READY)) return;
    this.ready = true;
    this.stopTimer();
    this.options.onState('shown');
    this.connect();
  };

  /** A new port each time: the page leaves the one before by itself. */
  private connect(): void {
    const page = this.frame?.contentWindow;
    if (!page) return;
    const { port1, port2 } = new MessageChannel();
    this.link = new PaneLink(port1);
    if (!this.options.watch(this.link, this.as)) return;
    page.postMessage({ type: PANE_PORT }, new URL(this.options.pageUrl).origin, [port2]);
  }

  private leave(): void {
    this.stopTimer();
    this.win?.removeEventListener('message', this.heard);
    this.link?.close();
    this.link = null;
    this.ready = false;
    this.frame = null;
  }

  private stopTimer(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }
}

