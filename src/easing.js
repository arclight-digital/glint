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
  const { stiffness = 180, damping = 20, mass = 1, velocity = 0, samples = 48 } = config;

  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));

  // Displacement from the resting position, starting at 1 and decaying to 0.
  let displacement;
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const c = (zeta * w0 - velocity) / wd;
    displacement = (t) => Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + c * Math.sin(wd * t));
  } else if (zeta === 1) {
    displacement = (t) => Math.exp(-w0 * t) * (1 + (w0 - velocity) * t);
  } else {
    const wd = w0 * Math.sqrt(zeta * zeta - 1);
    const a = (zeta * w0 - velocity + wd) / (2 * wd);
    const b = 1 - a;
    displacement = (t) => Math.exp(-zeta * w0 * t) * (a * Math.exp(wd * t) + b * Math.exp(-wd * t));
  }

  // Settling time: the envelope is e^(-zeta*w0*t), so solve it for SETTLE and
  // then walk forward until the actual curve — which oscillates inside that
  // envelope — agrees.
  const decay = zeta * w0;
  let duration = decay > 0 ? -Math.log(SETTLE) / decay : 1;
  const step = 1 / 240;
  for (let t = duration; t < duration + 2; t += step) {
    if (Math.abs(displacement(t)) < SETTLE) {
      duration = t;
      break;
    }
  }
  duration = Math.min(duration, 4);

  const points = [];
  for (let i = 0; i <= samples; i++) {
    const t = (i / samples) * duration;
    const progress = i === samples ? 1 : 1 - displacement(t);
    points.push(round(progress));
  }
  points[0] = 0;

  return {
    easing: `linear(${points.join(', ')})`,
    duration: Math.round(duration * 1000),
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
