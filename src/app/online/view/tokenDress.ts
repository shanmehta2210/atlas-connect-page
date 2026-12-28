/**
 * Where the pieces of a dressed token lie (Atlas 0.25's `layoutTokenLook`, AGPL-3.0-only), around the token's middle in map pixels, lowest
 * first: what lies behind it, its background, its art in the ring's opening, the ring, and the art that reaches over the ring.
 */
import { getTokenRingOuterDiameter } from '@atlas-vtt/shared/draw';
import type { LookArc, PlayerTokenLook } from '../scene/tokenLook';

export interface DressBox { x: number; y: number; width: number; height: number }
/** What a piece is cut to: a circle around the middle, or the ring's own shape, a picture as large as `box`. */
export type DressClip = { radius: number } | { box: DressBox };

export type DressPart =
  | { part: 'effect'; index: number; box: DressBox }
  | { part: 'back'; box: DressBox; clip: DressClip }
  /** `square`: the middle square of the art fills the box, as Atlas crops art for a ring. */
  | { part: 'art'; box: DressBox; clip: DressClip | null; square: boolean }
  | { part: 'ring'; box: DressBox }
  | { part: 'over'; box: DressBox; square: boolean; cut: 'mask' | { arc: LookArc; none: number; full: number } };

/** Art goes this much under the ring's edge, so that no gap shows (Atlas's `ART_BLEED`). */
const BLEED = 1.04;
/** Between these shares of the opening's radius the art over the ring comes in. */
const OVER = { none: 0.85, full: 0.92 };
/** The stone ring's opening. */
const STONE = { x: 0, y: -0.048, radius: 0.715 };

const boxAround = (width: number, height: number, x = 0, y = 0): DressBox => ({ x: x - width / 2, y: y - height / 2, width, height });

export interface DressSize {
  /** The token as wide as its cells, and the ring's width on each side. */
  diameter: number;
  stroke: number;
  /** The map's ring size setting. */
  ringScale: number;
}

/** `framed`: the token wears a ring, if only the stone one. `art`: the size of its art, null while it loads. */
export function dressParts(look: PlayerTokenLook, framed: boolean, art: { width: number; height: number } | null, { diameter, stroke, ringScale }: DressSize): DressPart[] {
  const whole = getTokenRingOuterDiameter(diameter, stroke, 1);
  const ring = framed ? look.ring ?? { ...STONE, span: 1, aspect: 1, builtIn: true as const, shape: undefined, reach: undefined } : null;
  const span = (ring?.span ?? 1) * whole;
  const ringBox = ring ? boxAround(span, span * ring.aspect, ring.builtIn ? 0 : (-ring.x * span) / 2, ring.builtIn ? 0 : (-ring.y * span) / 2) : null;
  const radius = !ring ? null : ring.builtIn ? diameter / 2
    : (Math.max(0, Math.min(ring.radius * BLEED, 1 - Math.abs(ring.x), ring.aspect - Math.abs(ring.y))) * span) / 2;
  const { scale, x, y } = look.art ?? { scale: 1, x: 0, y: 0 };
  const { width, height } = art ?? { width: 1, height: 1 };
  const longest = Math.max(width, height) || 1;
  const square = !look.art && radius !== null;
  // Art of its own, and art without a ring, is shown whole; the rest fills the opening.
  const side = square ? Math.max(radius, ring?.shape && ring.reach ? (ring.reach * BLEED * span) / 2 : 0) * 2 : 0;
  const artBox = square ? boxAround(side, side)
    : boxAround((whole * scale * width) / longest, (whole * scale * height) / longest, x * whole, y * whole);
  const clip: DressClip | null = ring?.shape && ringBox ? { box: ringBox } : radius === null ? null : { radius };
  const backClip: DressClip = clip ?? { radius: whole / 2 };
  const backBox = 'box' in backClip ? backClip.box : clip ? boxAround(backClip.radius * 2, backClip.radius * 2) : boxAround(whole, whole);
  const effects = (front: boolean): DressPart[] => (look.effects ?? []).flatMap((effect, index) =>
    ((effect.front === true) === front ? [{ part: 'effect' as const, index, box: boxAround(effect.span * whole, effect.span * whole) }] : []));
  const scaled = ringBox ? { x: ringBox.x * ringScale, y: ringBox.y * ringScale, width: ringBox.width * ringScale, height: ringBox.height * ringScale } : null;
  const inner = ring ? (ring.radius * span) / 2 : 0;
  return [
    ...effects(false),
    ...(look.back ? [{ part: 'back' as const, box: backBox, clip: backClip }] : []),
    ...(art ? [{ part: 'art' as const, box: artBox, clip, square }] : []),
    ...(scaled ? [{ part: 'ring' as const, box: scaled }] : []),
    ...(scaled && art && look.over ? [{
      part: 'over' as const, box: artBox, square,
      cut: 'mask' in look.over ? 'mask' as const : { arc: look.over, none: inner * OVER.none, full: inner * OVER.full },
    }] : []),
    ...effects(true),
  ];
}
