/**
 * "Boss entrance…" in a token's context menu while an online session runs: the GM unveils a foe (or anyone) to every
 * player at once, by the token's own art and name, so nothing is prepared per creature. A hidden token has it too: that
 * is the one worth unveiling. While the picture of a place is up, the menu also stands whoever the token is in it.
 */
import type { MenuItem, SceneSnapshot, TokenMenuContext, ViewsApi } from '@atlas-vtt/api-types';
import { onlineSessionStore } from '../onlineSessionStore';
import type { EntranceAsked, Stage } from '../stage';
import { ENTRANCE_LABEL, PERSON_HIDE_LABEL, PERSON_IN_LABEL, PERSON_OUT_LABEL, PERSON_TELL_LABEL, PERSON_UNKNOWN_LABEL } from '../ui/onlineCopy';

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

/** What a token's menu does with who stands in the picture: nothing while there is none. */
export function personProvider(views: Pick<ViewsApi, 'snapshot'>, stage: Pick<Stage, 'picture' | 'people' | 'addPerson' | 'tellName' | 'removePerson'>): (ctx: TokenMenuContext) => MenuItem[] {
  return (ctx) => {
    if (ctx.isPlayerView || ctx.kind !== 'map' || onlineSessionStore.getState().status !== 'hosting' || !stage.picture()) return [];
    const { tokenId } = ctx;
    const there = stage.people().find(({ token }) => token === tokenId);
    if (there) {
      return [
        ...(there.name ? [{ label: there.known ? PERSON_HIDE_LABEL : PERSON_TELL_LABEL, icon: there.known ? 'eye-off' : 'message-circle', onClick: () => stage.tellName(there.id, !there.known) }] : []),
        { label: PERSON_OUT_LABEL, icon: 'user-minus', onClick: () => stage.removePerson(there.id) },
      ];
    }
    const from = entranceOf(views.snapshot(ctx.viewId), tokenId);
    if (!from) return [];
    const { path, name, ring } = from;
    const add = (known: boolean) => (): void => stage.addPerson({ path, name, ring, known, token: tokenId });
    return [
      ...(name ? [{ label: PERSON_IN_LABEL, icon: 'user-plus', onClick: add(true) }] : []),
      { label: PERSON_UNKNOWN_LABEL, icon: 'user-plus', onClick: add(false) },
    ];
  };
}
