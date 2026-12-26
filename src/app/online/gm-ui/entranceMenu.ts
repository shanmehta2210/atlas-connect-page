/**
 * "Boss entrance…" in a token's context menu while an online session runs: the GM unveils a foe (or anyone) to every
 * player at once, by the token's own art and name, so nothing is prepared per creature. A hidden token has it too: that
 * is the one worth unveiling.
 */
import type { MenuItem, SceneSnapshot, TokenMenuContext, ViewsApi } from '@atlas-vtt/api-types';
import { onlineSessionStore } from '../onlineSessionStore';
import type { EntranceAsked } from '../stage';
import { ENTRANCE_LABEL } from '../ui/onlineCopy';

const DEFAULT_RING = '#ffffff';

/** What a token's entrance starts from: its art, its ring and the name the GM knows it by; null without art. */
export function entranceOf(snapshot: Pick<SceneSnapshot, 'objects'> | null, tokenId: string): EntranceAsked | null {
  const token = snapshot?.objects.tokens[tokenId];
  if (!token?.imagePath) return null;
  const { name, statblockName } = token as { name?: unknown; statblockName?: unknown };
  const called = [name, statblockName].find((each): each is string => typeof each === 'string' && each.trim() !== '') ?? '';
  return { path: token.imagePath, name: called.trim(), line: '', ring: token.showRing === false ? null : token.ringColor || DEFAULT_RING };
}

export function entranceProvider(views: Pick<ViewsApi, 'snapshot'>, ask: (from: EntranceAsked) => void): (ctx: TokenMenuContext) => MenuItem[] {
  return (ctx) => {
    if (ctx.isPlayerView || ctx.kind !== 'map' || onlineSessionStore.getState().status !== 'hosting') return [];
    const from = entranceOf(views.snapshot(ctx.viewId), ctx.tokenId);
    return from ? [{ label: ENTRANCE_LABEL, icon: 'sparkles', onClick: () => ask(from) }] : [];
  };
}
