/**
 * Atlas's tokens as the player window shows them, lowest layer first: the art clipped
 * to its circle (a marker until it has loaded) and turned by the token's rotation, the
 * ring when the token has one, a grey veil and a skull when it is downed; then, above every token, their bars,
 * nameplates, wheels and condition badges. On this
 * player's view only (`frame.overlay`), the tokens they control get a highlight ring, and
 * a token they drag or just dropped is drawn where they put it. A token whose place
 * changes glides there as in Atlas (`tokenGlides.ts`); on a lit scene only the player's own do.
 * The light of a lit scene (`lampsLayer.ts`) falls on the art as on the floor, and not on the rings that say whose
 * a token is, nor on its bars, nameplate and badges: those are read, not looked at.
 */
import { getTokenRingCenterRadius, getTokenRingOuterDiameter } from '@atlas-vtt/shared/draw';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '@atlas-vtt/shared/draw';
import type { PlayerToken } from '../../scene/sceneTypes';
import { intersects } from '../camera';
import type { ViewSurface } from '../ViewSurface';
import type { LayerFrame, PlayerLayer } from './layerTypes';
import { TokenGlides } from './tokenGlides';
import { DARKNESS_FOG_ID } from '../../scene/darknessFog';
import { turnOf } from '../turns';
import { drawTokenUi } from './tokenUiDrawing';
import { BarFills } from './barFills';
import { BadgeEntrances } from './badgeEntrances';
import { DOWNED_MOTION, DownedFades } from './downedFades';
import { HitJolts, type Jolt } from './hitJolts';
import { TokenEmphasis } from './tokenEmphasis';
import { restingTokenUIScale, selectedTokenUIScale } from '@atlas-vtt/shared/draw';
import type { MiniLayer } from '../minis/miniLayer';
import { prefersReducedMotion } from '../motion';
import { dressParts } from '../tokenDress';
import type { PlayerTokenLook } from '../../scene/tokenLook';

/** Without a mini layer (the web page) no mini is drawn, and three.js is never part of the page. */
const NO_MINIS: MiniLayer = { begin: () => undefined, add: () => undefined, draw: () => undefined, animating: () => false, dispose: () => undefined };

/** The stand-in drawn until a token's art has loaded. */
export const TOKEN_MARKER_COLOR = '#9aa0a6';
/** The ring around the tokens this player controls. */
export const CONTROLLED_RING_COLOR = '#facc15';
/** The ring around the token whose turn it is in a fight in turn order, for every player. */
export const TURN_RING_COLOR = '#f8fafc';

/** The flush over a token that is hit. */
const HIT_COLOR = '#c81e1e';
/** Milliseconds between the frames a token's video or animated picture asks for (25 a second: a video's rate, and above a picture's). */
export const MOVING_ART_FRAME_MS = 40;

export function createTokensLayer(options: { now?: () => number; reducedMotion?: () => boolean; minis?: MiniLayer; light?: PlayerLayer } = {}): PlayerLayer {
  // Sorted once per change of the tokens, not on every frame; ids kept for the overlay.
  let sorted: { tokens: Readonly<Record<string, PlayerToken>>; list: Array<[string, PlayerToken]> } | null = null;
  const byLayer = (tokens: Readonly<Record<string, PlayerToken>>): Array<[string, PlayerToken]> => {
    if (sorted === null || sorted.tokens !== tokens) sorted = { tokens, list: Object.entries(tokens).sort(([, a], [, b]) => a.layer - b.layer) };
    return sorted.list;
  };
  // Moves glide as Atlas's do, instead of jumping (a drop snapping to the grid, the GM moving a token).
  const now = options.now ?? (() => performance.now());
  const reducedMotion = options.reducedMotion ?? prefersReducedMotion;
  const glides = new TokenGlides(now, reducedMotion);
  // Bars ease to each new value as Atlas's do.
  const fills = new BarFills(now, reducedMotion);
  // New condition badges animate in as Atlas's do.
  const entrances = new BadgeEntrances(now, reducedMotion);
  // Going down and being healed fade as Atlas's do.
  const downedFades = new DownedFades(now, reducedMotion);
  // A token that is hit jolts.
  const jolts = new HitJolts(now, reducedMotion);
  // A selected token's UI grows, and its numbers show while it is hovered or selected, as on Atlas's scene.
  const emphasis = new TokenEmphasis(now, reducedMotion);
  // The 3D minis standing on tokens (the Tabletop extension's), over the art and under the bars and badges.
  const minis = options.minis ?? NO_MINIS;
  // Whether the last frame drew moving art (a video, an animated picture): the layer then asks to be drawn again, at its own pace.
  let moving = false;
  // The heroes nothing shows (`PlayerToken.kept`), of the last frame: drawn whole over the fog, with what is on them.
  let overFog: Array<() => void> = [];
  // Their bars and badges are asked for only then: those two end their frame after it.
  let open = false;
  const endUi = (): void => {
    if (!open) return;
    open = false;
    fills.end();
    entrances.end();
  };
  const busy = (): boolean => glides.animating() || fills.animating() || entrances.animating() || downedFades.animating() || jolts.animating() || emphasis.animating() || minis.animating();
  return {
    draw(surface, frame): void {
      let drawnMoving = false;
      overFog = [];
      endUi();
      open = true;
      const cellSize = frame.scene.map.cellSize;
      const stroke = computeTokenStrokeWidth(cellSize);
      const { controlled, positions, held, selected = null, hovered = null } = frame.overlay;
      const resting = restingTokenUIScale(cellSize);
      const selectedScale = selectedTokenUIScale(resting, frame.zoom || 1);
      glides.begin(frame.scene.sceneId);
      fills.begin(frame.scene.sceneId);
      entrances.begin(frame.scene.sceneId);
      downedFades.begin(frame.scene.sceneId);
      jolts.begin(frame.scene.sceneId);
      emphasis.begin(frame.scene.sceneId);
      minis.begin(frame);
      const turnToken = turnOf(frame.scene, controlled).tokenId;
      // A lit scene's darkness reaches players as a fog operation of its own: there only their tokens glide.
      const lit = Object.hasOwn(frame.scene.fog, DARKNESS_FOG_ID);
      // Every token's bars, nameplate and badges go above all the tokens, as Atlas's token UI layer lies above them,
      // so a token on a higher layer never covers a neighbour's.
      const uis: Array<() => void> = [];
      const raised: Array<() => void> = [];
      const marks: Array<() => void> = [];
      // Under the neighbours' art where nothing lights the scene, as ever; where something does, over the light.
      const markOver = (draw: () => void): void => { if (options.light && frame.scene.light) marks.push(draw); else draw(); };
      for (const [id, inScene] of byLayer(frame.scene.tokens)) {
        const target = positions.get(id) ?? inScene;
        const at = glides.position(id, { x: target.x, y: target.y }, id === held, !lit || controlled.has(id));
        const token = at.x === inScene.x && at.y === inScene.y ? inScene : { ...inScene, x: at.x, y: at.y };
        // Never 0 or negative: Atlas's formula gives nothing at half a cell or less.
        const size = Math.max(1, computeTokenPixelSize(cellSize, token.size));
        // The art, its rings, and the bars and badges around it.
        // A ring or art of its own can be three times as wide as the token.
        const reach = (size / 2 + stroke) * (token.look ? 3 * Math.max(1, token.ringScale ?? 1) : 1) + cellSize;
        if (!intersects({ x: token.x - reach, y: token.y - reach, width: reach * 2, height: reach * 2 }, frame.visible)) continue;
        // The map's ring size scales the ring, and the rings, badges and wheels placed on it (`TokenUIRenderer.ringRadius`).
        const ringScale = token.ringScale ?? 1;
        const ringRadius = getTokenRingCenterRadius(size * ringScale, stroke, ringScale);
        const downed = downedFades.progress(id, token.downed === true);
        const jolt = jolts.frame(id, token.hits ?? 0);
        const own = controlled.has(id);
        const kept = token.kept === true;
        if (kept) overFog.push(() => { if (drawArt(surface, frame, token, size, stroke, jolt, downed)) moving = true; });
        else if (drawArt(surface, frame, token, size, stroke, jolt, downed)) drawnMoving = true;
        if (token.mini) minis.add(id, token, token.x, token.y, size);
        const mark = kept ? (draw: () => void): void => { overFog.push(draw); } : markOver;
        if (own) mark(() => surface.circle(token.x, token.y, ringRadius + stroke * 1.5, { stroke: CONTROLLED_RING_COLOR, lineWidth: stroke }));
        // Whose turn it is, outside the player's own ring so both show.
        if (id === turnToken) mark(() => surface.circle(token.x, token.y, ringRadius + stroke * 3, { stroke: TURN_RING_COLOR, lineWidth: stroke, alpha: 0.9 }));
        entrances.seeToken(id);
        // A held or dragged token's UI rests, as Atlas's does.
        const shown = emphasis.frame(id, id === selected && id !== held, id === selected || id === hovered);
        const ui = (): void => drawTokenUi(surface, token, { size, cellSize, ringRadius }, {
          barFrame: (slot, share) => fills.frame(`${id}:${slot}`, share),
          badgeFrame: (badge) => entrances.frame(id, badge),
          uiScale: resting + (selectedScale - resting) * shown.selected,
          numbers: shown.numbers,
          numbersAloneScale: selectedScale,
          dark: frame.dark ?? true,
        });
        // The selected token's UI is raised above its neighbours', as Atlas raises it.
        if (kept) overFog.push(ui);
        else if (id === selected) raised.push(ui);
        else uis.push(ui);
      }
      minis.draw(surface, frame);
      options.light?.draw(surface, frame);
      for (const ui of [...marks, ...uis, ...raised]) ui();
      glides.end();
      if (overFog.length === 0) endUi();
      downedFades.end();
      jolts.end();
      emphasis.end();
      moving = drawnMoving;
    },
    drawOverFog(): void {
      const late = overFog;
      overFog = [];
      for (const draw of late) draw();
      endUi();
    },
    animating: () => moving || busy(),
    // Alone, moving art is drawn at its own pace; with anything else animating the view draws every frame.
    frameInterval: () => (busy() ? 0 : MOVING_ART_FRAME_MS),
    dispose: () => {
      minis.dispose();
      options.light?.dispose?.();
    },
  };
}

/** `downed`: how far the token is into Atlas's downed look, 0 alive to 1: its art and ring greyed over, and the skull. */
/**
 * The token as Atlas's `SpriteFactory` builds it. Framed: the art cover-fitted in a circle, under Atlas's glass dome and
 * ring. Unframed (no ring): the whole artwork, contain-fitted, with neither (`syncTokenArtwork`). Only the art turns with
 * the token's rotation; the dome and ring stay upright, as Atlas rotates the sprite alone.
 */
function drawArt(surface: ViewSurface, frame: LayerFrame, standing: PlayerToken, size: number, stroke: number, jolt: Jolt, downed: number): boolean {
  const token = jolt.shift === 0 ? standing : { ...standing, x: standing.x + jolt.shift * size };
  const radius = size / 2;
  // A video token's video, once it has come; else its picture (a still, or an animated picture, which plays as it is touched).
  const clip = token.video ? frame.images(token.video) : null;
  const own = token.look?.art ? frame.images(token.look.art.image) : null;
  const art = own ?? (clip?.touch ? clip : frame.images(token.image));
  const framed = token.ring !== null;
  const moves = art?.touch !== undefined;
  art?.touch?.();
  if (token.look) drawDressed(surface, frame, token, token.look, art, own !== null, { size, stroke, downed });
  else drawAsEver(surface, token, art, { size, stroke, downed });
  // The skull stays upright, spans the token and settles from a little larger as it fades in.
  if (downed > 0) {
    const scale = DOWNED_MOTION.emblemScale - (DOWNED_MOTION.emblemScale - 1) * downed;
    surface.downedEmblem(token.x, token.y, size * scale, downed * DOWNED_MOTION.emblemOpacity);
  }
  // The flush of a hit, over framed art only: art without a ring has no edge to hold it.
  if (jolt.flush > 0 && framed) surface.circle(token.x, token.y, radius, { fill: HIT_COLOR, alpha: jolt.flush });
  if (token.instance !== undefined) drawInstanceBadge(surface, token, size, stroke, token.instance);
  // Whether this token's art moves: the view draws again for it.
  return moves;
}

type Art = ReturnType<LayerFrame['images']>;
interface DrawnSize { size: number; stroke: number; downed: number }

/** The token under Atlas's stone ring, or without one: what every token was before Atlas 0.25. */
function drawAsEver(surface: ViewSurface, token: PlayerToken, art: Art, { size, stroke, downed }: DrawnSize): void {
  const radius = size / 2;
  const framed = token.ring !== null;
  const moves = art?.touch !== undefined;
  surface.push(token.x, token.y, (token.rotation * Math.PI) / 180, 1);
  if (art) {
    // Without a ring the art has the ring's room too, as in Atlas.
    const room = getTokenRingOuterDiameter(size, stroke, 1);
    const fit = framed ? Math.max(size / art.width, size / art.height) : Math.min(room / art.width, room / art.height);
    const width = art.width * fit;
    const height = art.height * fit;
    const clip = framed ? { x: 0, y: 0, radius } : null;
    surface.image(art.image, -width / 2, -height / 2, width, height, clip, { still: !moves });
    // The grey copy of a picture is made once: a moving one is dimmed by a flat grey disc instead.
    if (downed > 0 && moves) surface.circle(0, 0, radius, { fill: '#4a4c50', alpha: downed * 0.7 });
    else if (downed > 0) surface.image(art.image, -width / 2, -height / 2, width, height, clip, { lifeless: true, alpha: downed });
  } else {
    surface.circle(0, 0, radius, { fill: TOKEN_MARKER_COLOR });
  }
  surface.pop();
  if (token.ring !== null) {
    surface.glassDome(token.x, token.y, size);
    // Atlas's ring texture at Atlas's size (SpriteFactory.createTokenRing): the art plus a stroke's width on each side,
    // scaled by the map's ring size.
    const ringScale = token.ringScale ?? 1;
    const diameter = getTokenRingOuterDiameter(size * ringScale, stroke, ringScale);
    surface.tokenRing(token.x, token.y, diameter, size, token.ring);
    if (downed > 0) surface.tokenRing(token.x, token.y, diameter, size, token.ring, { lifeless: true, alpha: downed });
  }
}

/** The token as Atlas 0.25 dresses it (`tokenDress.ts`): everything turns with it but the glass dome. `ownArt`: the picture its look brings is there. */
function drawDressed(surface: ViewSurface, frame: LayerFrame, token: PlayerToken, given: PlayerTokenLook, art: Art, ownArt: boolean, { size, stroke, downed }: DrawnSize): void {
  // As Atlas does: while a picture has not come, what is placed for it waits, and the stone ring stands in for the ring.
  const look: PlayerTokenLook = { ...given };
  if (!ownArt) delete look.art;
  const shape = look.ring?.shape ? frame.images(look.ring.shape) : null;
  if (look.ring?.shape && !shape) {
    look.ring = { ...look.ring };
    delete look.ring.shape;
  }
  const turn = (token.rotation * Math.PI) / 180;
  const color = token.ring ?? '#ffffff';
  const moves = art?.touch !== undefined;
  const ringScale = token.ringScale ?? 1;
  const parts = dressParts(look, token.ring !== null, art, { diameter: size, stroke, ringScale });
  type Box = { x: number; y: number; width: number; height: number };
  type Picture = Parameters<ViewSurface['image']>[0];
  const put = (picture: Picture | null, box: Box, radius: number | null, how: { square?: boolean; moving?: boolean } = {}): void => {
    if (!picture) return;
    const clip = radius === null ? null : { x: 0, y: 0, radius };
    const square = how.square ? { square: true } : {};
    surface.image(picture, box.x, box.y, box.width, box.height, clip, { still: !how.moving, ...square });
    // The grey copy of a picture is made once: a moving one is dimmed by a flat grey disc instead.
    if (downed > 0 && how.moving) surface.circle(0, 0, radius ?? size / 2, { fill: '#4a4c50', alpha: downed * 0.7 });
    else if (downed > 0) surface.image(picture, box.x, box.y, box.width, box.height, clip, { lifeless: true, alpha: downed, ...square });
  };
  surface.push(token.x, token.y, turn, 1);
  if (!art) surface.circle(0, 0, size / 2, { fill: TOKEN_MARKER_COLOR });
  // Atlas lays its glass over art that stays in a round opening, under the ring.
  const round = parts.find((part) => part.part === 'art');
  const glass = round?.part === 'art' && round.clip && 'radius' in round.clip && !look.over ? round.clip.radius * 2 : null;
  const dome = (): void => {
    if (glass === null) return;
    surface.pop();
    surface.glassDome(token.x, token.y, glass);
    surface.push(token.x, token.y, turn, 1);
  };
  for (const part of parts) {
    const { box } = part;
    if (part.part === 'effect') {
      const effect = look.effects?.[part.index];
      const picture = effect ? frame.images(effect.image) : null;
      if (effect && picture) put(effect.dyed ? surface.dyed(picture.image, color, false) : picture.image, box, null);
    } else if (part.part === 'back' && look.back) {
      const { back } = look;
      const radius = 'radius' in part.clip ? part.clip.radius : null;
      if ('color' in back && radius !== null) surface.circle(0, 0, radius, { fill: back.color });
      else if ('image' in back) {
        const picture = frame.images(back.image);
        if (picture && radius !== null) put(picture.image, box, radius);
        else if (picture && shape) put(surface.cut(picture.image, box, box, { image: shape.image }), box, null);
      } else {
        const colors = 'color' in back ? [back.color, back.color] as const : back.colors;
        put(surface.cut(colors, box, box, shape && radius === null ? { image: shape.image } : { radius: radius ?? size / 2 }), box, null);
      }
    } else if (part.part === 'art' && art) {
      const { clip, square } = part;
      if (clip && 'box' in clip && shape) put(surface.cut(art.image, box, clip.box, { image: shape.image }, { square, moving: moves }), clip.box, null, { moving: moves });
      else put(art.image, box, clip && 'radius' in clip ? clip.radius : null, { square, moving: moves });
    } else if (part.part === 'ring') {
      dome();
      const ring = look.ring;
      const picture = ring ? frame.images(ring.image) : null;
      if (ring && picture) put(ring.dye ? surface.dyed(picture.image, color, ring.dye === 'grey') : picture.image, box, null);
      else {
        const diameter = getTokenRingOuterDiameter(size * ringScale, stroke, ringScale);
        surface.tokenRing(0, 0, diameter, size, color);
        if (downed > 0) surface.tokenRing(0, 0, diameter, size, color, { lifeless: true, alpha: downed });
      }
    } else if (part.part === 'over' && art && look.over) {
      const mask = 'mask' in look.over ? frame.images(look.over.mask) : null;
      if (part.cut !== 'mask') put(surface.cut(art.image, box, box, part.cut, { square: part.square, moving: moves }), box, null, { moving: moves });
      else if (mask) put(surface.cut(art.image, box, box, { image: mask.image }, { square: part.square, moving: moves }), box, null, { moving: moves });
    }
  }
  surface.pop();
}

/**
 * Atlas's instance badge (`updateInstanceBadge`): a black disc with a grey rim on the ring band, up and to the right,
 * with the number in white bold. Atlas places it on the ring as the token's own size draws it, whatever the ring size.
 */
function drawInstanceBadge(surface: ViewSurface, token: PlayerToken, size: number, stroke: number, number: number): void {
  const radius = Math.max(8, size * 0.14);
  const fontSize = Math.max(10, radius * 1.3);
  const ringRadius = getTokenRingCenterRadius(size, stroke, 1);
  const x = token.x + ringRadius * Math.SQRT1_2;
  const y = token.y - ringRadius * Math.SQRT1_2;
  surface.circle(x, y, radius, { fill: '#000000' });
  surface.circle(x, y, radius, { stroke: '#555555', lineWidth: 1.5 });
  surface.text(String(number), x, y, { font: `bold ${fontSize}px Arial, sans-serif`, color: '#ffffff', align: 'center' });
}
