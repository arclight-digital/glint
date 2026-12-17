/**
 * Core presets.
 *
 * A preset is a function of context that returns the element's *hidden*
 * state — the styles it holds before it is revealed. The revealed state is
 * whatever the stylesheet already says, which is what makes tier 0 possible:
 * remove glint entirely and every element is already in its final state.
 *
 * ── Naming ──────────────────────────────────────────────────────────────────
 * Presets are named for where the element comes **from**, never for the
 * direction it travels. `fade-from-left` starts off to the left and moves
 * right into place.
 *
 * The familiar short names are aliases of the explicit ones:
 *
 *   fade-up     → fade-from-below    (starts below, rises)
 *   fade-down   → fade-from-above    (starts above, drops)
 *   fade-left   → fade-from-left     (starts left of place, moves right)
 *   fade-right  → fade-from-right    (starts right of place, moves left)
 *
 * `fade-from-start` / `fade-from-end` are the logical-property versions and
 * are the ones to reach for: they follow the element's writing direction, so
 * they mirror correctly under RTL without a second stylesheet.
 */

/**
 * @typedef {object} PresetContext
 * @property {string} distance  a CSS length, e.g. '24px'
 * @property {'ltr'|'rtl'} dir  the element's resolved writing direction
 */

/** @typedef {(ctx: PresetContext) => Record<string, string|number>} Preset */

const t = (x, y) => ({ transform: `translate3d(${x}, ${y}, 0)` });

/** Negate a CSS length without assuming pixels, including CSS math/var functions. */
const neg = (d) => {
  const s = String(d).trim();
  if (/^-?[\d.]/.test(s)) return s.startsWith('-') ? s.slice(1) : `-${s}`;
  if (/^\+[\d.]/.test(s)) return `-${s.slice(1)}`;
  return `calc(-1 * ${s})`;
};

/** @type {Record<string, Preset>} */
export const corePresets = {
  fade: () => ({ opacity: 0 }),

  'fade-from-below': ({ distance }) => ({ opacity: 0, ...t(0, distance) }),
  'fade-from-above': ({ distance }) => ({ opacity: 0, ...t(0, neg(distance)) }),
  'fade-from-left': ({ distance }) => ({ opacity: 0, ...t(neg(distance), 0) }),
  'fade-from-right': ({ distance }) => ({ opacity: 0, ...t(distance, 0) }),

  'fade-from-start': ({ distance, dir }) => ({
    opacity: 0,
    ...t(dir === 'rtl' ? distance : neg(distance), 0),
  }),
  'fade-from-end': ({ distance, dir }) => ({
    opacity: 0,
    ...t(dir === 'rtl' ? neg(distance) : distance, 0),
  }),
};

/** Short names kept for muscle memory. Each maps to exactly one explicit name. */
export const coreAliases = {
  'fade-up': 'fade-from-below',
  'fade-down': 'fade-from-above',
  'fade-left': 'fade-from-left',
  'fade-right': 'fade-from-right',
  'fade-start': 'fade-from-start',
  'fade-end': 'fade-from-end',
  'fade-in': 'fade',
};

/**
 * Build a preset lookup that resolves aliases.
 *
 * An unresolved name reveals the element rather than hiding it, which is the
 * right failure but an invisible one — and the two tiers fail differently.
 * The JS engine skips the element entirely; the CSS tier still matches the
 * generic `[data-reveal]` rule and fades it. So the same typo animates or does
 * not depending on the browser, and nothing says why. Hence the warning: once
 * per name, on the same channel as the rest of glint's diagnostics.
 *
 * @param {Record<string, Preset>} presets
 * @param {Record<string, string>} aliases
 * @param {string} [hint]  appended to the warning; the core set points at /full
 * @returns {(name: string) => Preset | undefined}
 */
export function makeResolver(presets, aliases, hint = '') {
  const warned = new Set();
  return (name) => {
    const resolved = Object.hasOwn(aliases, name) ? aliases[name] : name;
    const preset = Object.hasOwn(presets, resolved) ? presets[resolved] : undefined;
    if (!preset && !warned.has(name)) {
      warned.add(name);
      console.warn(`[glint] unknown preset ${JSON.stringify(name)} — nothing will animate.${hint}`);
    }
    return preset;
  };
}

export const resolveCorePreset = makeResolver(
  corePresets,
  coreAliases,
  " Check the spelling, or import from '@arclux/glint/full' if it is one of the extended presets (zoom, rise, blur, slide, flip, rotate, wipe).",
);
