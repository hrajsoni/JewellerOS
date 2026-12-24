/**
 * Geometry of the code field, in px of its 316 × 120 box.
 */
export const LENGTH = 6;
export const GROUP = 3;

export const FIELD_W = 316;
export const FIELD_H = 120;
export const MID_Y = FIELD_H / 2;

export const HALF_W = 144;
export const CAPSULE = 56;
export const CAP_R = CAPSULE / 2;
export const GAP = FIELD_W - 2 * HALF_W;
export const HINGE_X = FIELD_W / 2;
/** Line ends of a half at rest, as distances from the hinge. */
export const INNER = HINGE_X - (HALF_W - CAP_R);
export const OUTER = HINGE_X - CAP_R;

export const PITCH = HALF_W / GROUP;
export const slotX = (i: number) =>
  i < GROUP ? PITCH / 2 + i * PITCH : HALF_W + GAP + PITCH / 2 + (i - GROUP) * PITCH;
/** Distance of slot i from the hinge, along its own half. */
export const slotDist = (i: number) => Math.abs(slotX(i) - HINGE_X);
export const sideOf = (i: number): 0 | 1 => (i < GROUP ? 0 : 1);

export const DASH = 10;
export const DASH_W = 3;

/** Digits: 30 px figures; the baseline sits this far below the centre line so the figures look centred. */
export const DIGIT_SIZE = 30;
export const DIGIT_BASELINE = 10.6;
/** Height a half needs to carry a figure (glyph + breathing room). */
export const GLYPH_H = 22;

/** The empty-slot chip (raised circle with the caret). */
export const CHIP = 44;

/** The finished checkmark. */
export const TICK = { short: 54, long: 112, angleShort: 45, angleLong: 52, stroke: 12 };

const rad = (deg: number) => (deg * Math.PI) / 180;
const shortDx = TICK.short * Math.cos(rad(TICK.angleShort));
const shortDy = TICK.short * Math.sin(rad(TICK.angleShort));
const longDx = TICK.long * Math.cos(rad(TICK.angleLong));
const longDy = TICK.long * Math.sin(rad(TICK.angleLong));

/** Where the hinge ends up, so the finished tick's bounding box is centred in the field box. */
export const VERTEX = {
  x: HINGE_X - (longDx - shortDx) / 2,
  y: MID_Y + Math.max(shortDy, longDy) / 2,
};

/** The pour: digits slide down the slopes with this acceleration (px/s²) once the halves pass 15°. */
export const GRAVITY = 1160;
/** Over its last px a digit is swallowed by the joint (shrinks and fades). */
export const ABSORB = 26;
/** How fast green flows from the joint to the tips (px/s). */
export const GREEN_SPEED = 200;
