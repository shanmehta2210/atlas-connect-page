/** The scene wire format's bounds and defaults, held by both sides. Imports only the record types beside it. */
import type { PlayerMeasurement } from './sceneTypes';

/** Atlas's cone of a collection without a cone angle (`DEFAULT_CONE_ANGLE`; a test keeps them equal), here since the wire format imports nothing. */
export const PLAYER_DEFAULT_CONE_ANGLE = 90;

/**
 * A GM from before the page's tools sent no measurement, no snap flag or no cone angle: Atlas's defaults. One from
 * before `ruleDistance` measured squares like cells, so it is the distance per cell (as Atlas's remote view fills it).
 */
export function withMeasurementDefaults(measurement: Partial<PlayerMeasurement> | undefined): PlayerMeasurement {
  const filled: Omit<PlayerMeasurement, 'ruleDistance'> & Partial<Pick<PlayerMeasurement, 'ruleDistance'>> = {
    mode: 'metric', unitType: 'feet', unitDistance: 5, diagonalRule: 'equidistant', rangeBands: [], snapToGrid: true,
    coneAngle: PLAYER_DEFAULT_CONE_ANGLE, ...measurement,
  };
  return { ...filled, ruleDistance: measurement?.ruleDistance ?? filled.unitDistance };
}

/** Bounds both sides hold scene data to; the projection clips to them so its output always validates. */
/** Distinct videos a scene's tokens send players: Atlas plays at most this many token videos at once on a desktop. */
export const MAX_TOKEN_VIDEOS = 16;

export const SCENE_LIMITS = {
  idLength: 128,
  stringLength: 512,
  textLength: 10_000,
  /** Keeps one fog operation well under a fog part's budget. */
  points: 5_000,
  /** Rings cut out of one drawing's fill (Atlas 0.16). */
  holes: 64,
  records: 10_000,
  conditions: 64,
  /** Longest condition name players get. */
  conditionName: 64,
  /** What a condition does: a few sentences. */
  conditionText: 600,
  /** Readable pins players get of one scene. */
  pins: 200,
  /** Doors players get of one scene. */
  doors: 400,
  /** Lamps players get of one scene, and the corners of one lamp's reach or of one ambient zone: together well under a message. */
  lamps: 64,
  lampCorners: 128,
  /** Corners of the outline of what players only remember (`PlayerLight.past`). */
  pastCorners: 1_500,
  lightZones: 32,
  pinLabel: 8,
  pinTitle: 120,
  /** Atlas 0.14's pin name (`MAX_PIN_NAME`). */
  pinName: 60,
  /** A token has this many resource sockets; the window draws the first two. */
  resources: 6,
  widgets: 64,
  initiativeEntries: 200,
  rangeBands: 32,
  /** Atlas's `MAX_MEASURES` (per level) and `MAX_RULER_POINTS`. */
  measures: 256,
  measurePoints: 64,
  /** The most a measure's `tabletop` field may take, as JSON. */
  measureExtraBytes: 8 * 1024,
  /** Atlas 0.15's `MAX_MOVEMENT_STEPS` and `MAX_STEP_NAME`. */
  movementSteps: 4,
  stepName: 24,
  /** The heroes whose portraits stand under the picture of a place. */
  stageHeroes: 12,
  /** The name of a place, and the name and line of an entrance. */
  stageText: 120,
  /** Who the heroes meet in a picture. */
  stagePeople: 8,
  /** A title card: its screens, the lines of one and the letters of a line. */
  cardScreens: 12,
  cardLines: 8,
  cardText: 240,
} as const;

type Range = readonly [min: number, max: number];

/** Inclusive numeric bounds both sides hold scene values to, so no value can stall a renderer. */
export const SCENE_RANGES = {
  gridSize: [1, 10_000],
  cellSize: [1, 10_000],
  mapSize: [0, 200_000],
  /** A number of a map's matrix: its scale and turn terms are a map's size at most, its offsets that and more. */
  mapMatrix: [-1_000_000, 1_000_000],
  coordinate: [-10_000_000, 10_000_000],
  stroke: [0, 10_000],
  fontSize: [1, 1_000],
  textScale: [0.01, 100],
  tokenSize: [0.05, 100],
  textBox: [0, 200_000],
  opacity: [0, 1],
  unitDistance: [0, 1_000_000],
  rangeBand: [1, 1_000_000],
  /** A wheel's current and maximum values. */
  resourceValue: [-1_000_000, 1_000_000],
  /** A wheel's socket: the first two are bars. */
  wheelSlot: [2, 5],
  /** The number on a look-alike's badge. */
  instance: [1, 9_999],
  /** The map's ring size setting (`tokenRingSize`). */
  ringScale: [0.25, 4],
  /** A mini's size on its token's footprint. */
  miniScale: [0.2, 4],
  /** A mini's turn on its token, in degrees. */
  miniTurn: [0, 360],
  /** A line measure's width, map pixels, above 0. */
  lineWidth: [0, 100_000],
  /** One channel of a lamp's light, its strength included. */
  lampColor: [0, 100],
  /** How far an aura reaches, game units, above 0 (Atlas's `MAX_AURA`). */
  auraReach: [0, 100_000],
  /** A token's height in game units (Atlas 0.15's `MAX_TOKEN_HEIGHT` either way). */
  elevation: [-100_000, 100_000],
  /** A token's speed in game units, above 0 (Atlas 0.15's `MAX_MOVEMENT_SPEED`). */
  speed: [0, 100_000],
  /** A movement step's multiple of the speed, above 0 (Atlas 0.15's `MAX_STEP_MULTIPLE`). */
  stepMultiple: [0, 100],
  /** How often a token was hit while its players had the scene. */
  hits: [0, 1_000_000],
  /** How long an entrance waits for its music, in milliseconds. */
  stageWait: [0, 6_000],
  /** What a die of a death move can show. */
  fateDie: [1, 12],
} as const satisfies Record<string, Range>;
