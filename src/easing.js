/**
 * Easing.
 *
 * The defaults are ARC UI's motion curves, spelled here as literals so that
 * glint stays usable outside the design system. `arc-ui.css` re-points the
 * `--reveal-easing` token at `var(--ease-out)` for consumers who have the
 * token tree loaded, so the two never drift.
 *
 * Springs are supported, but not as a runtime physics engine. `spring()`
 * samples a damped harmonic oscillator once and returns a CSS `linear()`
 * string plus the duration at which the motion has settled. That string is a
 * plain easing value: it works in WAAPI, in a stylesheet, and in the
 * scroll-driven CSS tier, and it costs nothing per element per frame.
 * `linear()` is Baseline Widely Available.
 */

/** ARC UI's motion curves. `out` is the entrance curve and glint's default. */
export const EASINGS = {
  /** Entrances. Covers most of its distance immediately, then settles. */
  out: 'cubic-bezier(0.16, 1, 0.3, 1)',
  /** Symmetric — for something that stays put. Rarely right for a reveal. */
  standard: 'cubic-bezier(0.4, 0, 0.2, 1)',
  /** Exits. Included for completeness; a reveal should not use it. */
  in: 'cubic-bezier(0.7, 0, 0.84, 0)',
  /** A slight overshoot. Motivated motion only. */
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  linear: 'linear',
};

const SETTLE = 0.001;
const MAX_DURATION = 4;

/**
 * Sample a spring into a CSS `linear()` easing.
 *
 * @param {object} [config]
 * @param {number} [config.stiffness=180]
 * @param {number} [config.damping=20]
 * @param {number} [config.mass=1]
 * @param {number} [config.velocity=0]  initial velocity, in units of the total travel per second
 * @param {number} [config.samples=48]  more samples = closer fit, longer string
 * @returns {{ easing: string, duration: number }} duration in ms
 */
export function spring(config = {}) {
  let { stiffness = 180, damping = 20, mass = 1, velocity = 0, samples = 48 } = config ?? {};
  if (!Number.isFinite(stiffness) || stiffness <= 0) stiffness = 180;
  if (!Number.isFinite(mass) || mass <= 0) mass = 1;
  if (!Number.isFinite(damping) || damping < 0) damping = 20;
  if (!Number.isFinite(velocity)) velocity = 0;
  samples = Number.isFinite(samples) && samples >= 1 ? Math.round(samples) : 48;

  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  const alpha = zeta * w0;

  // Displacement from the resting position, starting at 1 and decaying to 0.
  // Also compute an analytic upper bound on the settling time (capped at
  // MAX_DURATION) so walking backward from it finds the last time the curve
  // exceeds SETTLE — never stopping early on an underdamped zero-crossing and
  // never falling short on a slow overdamped tail.
  let displacement;
  let upper = MAX_DURATION;

  if (Math.abs(zeta - 1) < 1e-7) {
    const b = w0 - velocity;
    displacement = (t) => Math.exp(-w0 * t) * (1 + b * t);
  } else if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const c = (alpha - velocity) / wd;
    displacement = (t) => Math.exp(-alpha * t) * (Math.cos(wd * t) + c * Math.sin(wd * t));
    if (alpha > 0) {
      const amp = Math.hypot(1, c);
      upper = Math.min(MAX_DURATION, Math.max(0, Math.log(amp / SETTLE) / alpha));
    }
  } else {
    const wd = w0 * Math.sqrt(zeta * zeta - 1);
    const r1 = -alpha + wd; // slow root (< 0)
    const r2 = -alpha - wd; // fast root (< 0)
    const a = (alpha - velocity + wd) / (2 * wd);
    const b = 1 - a;
    // Keep exponents negative inside each exp() so large alpha*t never
    // overflows Math.exp(wd * t) into 0 * Infinity = NaN.
    displacement = (t) => a * Math.exp(r1 * t) + b * Math.exp(r2 * t);
    const amp = Math.abs(a) + Math.abs(b);
    upper = Math.min(MAX_DURATION, Math.max(0, Math.log(amp / SETTLE) / -r1));
  }

  const step = 1 / 240;
  let duration = step;
  for (let t = upper; t > 0; t -= step) {
    if (Math.abs(displacement(t)) >= SETTLE) {
      duration = Math.min(MAX_DURATION, t + step);
      break;
    }
  }

  const points = [];
  for (let i = 0; i <= samples; i++) {
    const t = (i / samples) * duration;
    const progress = i === samples ? 1 : 1 - displacement(t);
    points.push(round(progress));
  }
  points[0] = 0;

  return {
    easing: `linear(${points.join(', ')})`,
    duration: Math.max(1, Math.round(duration * 1000)),
  };
}

function round(n) {
  return Math.round(n * 10000) / 10000;
}

/**
 * Resolve an easing name to a CSS value. Unknown values pass through, so
 * `easing: 'linear(0, 0.4, 1)'` or any `cubic-bezier()` works verbatim.
 *
 * @param {string} value
 * @returns {string}
 */
export function resolveEasing(value) {
  if (!value) return EASINGS.out;
  return Object.prototype.hasOwnProperty.call(EASINGS, value) ? EASINGS[value] : value;
}
