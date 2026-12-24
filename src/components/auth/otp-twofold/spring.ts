/**
 * A damped spring as a GSAP ease: physical overshoot and settle, with exact, repeatable timing.
 */
export interface Spring {
  /** Damping ratio ζ (0–1): lower bounces more. */
  damping: number;
  /** Natural frequency in Hz: higher is faster. */
  frequency: number;
}

const settle = ({ damping, frequency }: Spring) =>
  Math.log(250) / (damping * 2 * Math.PI * frequency);

export function springEase(spring: Spring) {
  const w = 2 * Math.PI * spring.frequency;
  const z = spring.damping;
  const wd = w * Math.sqrt(1 - z * z);
  const T = settle(spring);
  const x = (t: number) =>
    1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
  const end = x(T);
  return (p: number) => (p >= 1 ? 1 : x(p * T) / end);
}

export const springDuration = settle;

/** The time (s) at which a spring tween first reaches `value` (0–1) of its travel. */
export function springTimeAt(spring: Spring, value: number) {
  const ease = springEase(spring);
  const T = settle(spring);
  for (let i = 1; i <= 400; i++) if (ease(i / 400) >= value) return (i / 400) * T;
  return T;
}

/** The motion vocabulary of the field. */
export const SPRINGS = {
  /** A digit dropping into its slot. */
  drop: { damping: 0.62, frequency: 2.6 },
  /** The chip moving to the next slot: it leaves as the figure lands, so it never sits under the next one. */
  chip: { damping: 0.86, frequency: 3.4 },
  /** A complete half tipping back level on the dash (one soft rebound). */
  tip: { damping: 0.42, frequency: 2 },
  /** The fold: heavy and sure, about 4 % overshoot. */
  fold: { damping: 0.72, frequency: 1.05 },
  /** A wrong code: the halves ease apart and back, no overshoot. */
  part: { damping: 0.92, frequency: 1.6 },
  /** Buttons and text that rise into place. */
  rise: { damping: 0.78, frequency: 1.9 },
} satisfies Record<string, Spring>;
