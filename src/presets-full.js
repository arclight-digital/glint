/**
 * The full preset set: everything in `presets.js`, plus scale, blur, flip and
 * rotate. Split out so that the common case — a page that fades things up —
 * does not pay for the rest.
 *
 * Same rule as the core set: a preset describes the element's hidden state,
 * named for where it comes from.
 */

import { corePresets, coreAliases, makeResolver } from './presets.js';

const t = (x, y) => `translate3d(${x}, ${y}, 0)`;
const neg = (d) => {
  const s = String(d).trim();
  if (/^-?[\d.]/.test(s)) return s.startsWith('-') ? s.slice(1) : `-${s}`;
  if (/^\+[\d.]/.test(s)) return `-${s.slice(1)}`;
  return `calc(-1 * ${s})`;
};

/** @type {Record<string, import('./presets.js').Preset>} */
export const fullPresets = {
  ...corePresets,

  /* Scale. `zoom-in` starts small and grows — the element arrives towards you. */
  'zoom-in': () => ({ opacity: 0, transform: 'scale(0.92)' }),
  'zoom-out': () => ({ opacity: 0, transform: 'scale(1.08)' }),

  /* Scale plus travel. The one that reads as "lifting into place". */
  'rise-from-below': ({ distance }) => ({
    opacity: 0,
    transform: `${t(0, distance)} scale(0.96)`,
  }),

  /* Blur. Expensive to composite on large elements — use it on small ones. */
  'blur-in': () => ({ opacity: 0, filter: 'blur(12px)' }),
  'blur-from-below': ({ distance }) => ({
    opacity: 0,
    filter: 'blur(12px)',
    transform: t(0, distance),
  }),

  /* Travel with no fade. Good on solid cards where a fade reads as a flicker. */
  'slide-from-below': ({ distance }) => ({ transform: t(0, distance) }),
  'slide-from-above': ({ distance }) => ({ transform: t(0, neg(distance)) }),
  'slide-from-left': ({ distance }) => ({ transform: t(neg(distance), 0) }),
  'slide-from-right': ({ distance }) => ({ transform: t(distance, 0) }),
  'slide-from-start': ({ distance, dir }) => ({
    transform: t(dir === 'rtl' ? distance : neg(distance), 0),
  }),
  'slide-from-end': ({ distance, dir }) => ({
    transform: t(dir === 'rtl' ? neg(distance) : distance, 0),
  }),

  /* Rotation. Needs a perspective to read as depth rather than a squash. */
  'flip-from-below': () => ({
    opacity: 0,
    transform: 'perspective(1000px) rotateX(-18deg)',
    'transform-origin': 'center bottom',
  }),
  'flip-from-above': () => ({
    opacity: 0,
    transform: 'perspective(1000px) rotateX(18deg)',
    'transform-origin': 'center top',
  }),
  'rotate-in': () => ({ opacity: 0, transform: 'rotate(-6deg) scale(0.96)' }),

  /* Wipe. Reveals along the block axis without moving the element, so it does
     not disturb neighbouring layout the way a translate can appear to. */
  'wipe-from-below': () => ({
    opacity: 0,
    'clip-path': 'inset(100% 0 0 0)',
  }),
  'wipe-from-above': () => ({
    opacity: 0,
    'clip-path': 'inset(0 0 100% 0)',
  }),
};

export const fullAliases = {
  ...coreAliases,
  'zoom-up': 'rise-from-below',
  rise: 'rise-from-below',
  'blur-up': 'blur-from-below',
  'slide-up': 'slide-from-below',
  'slide-down': 'slide-from-above',
  'slide-left': 'slide-from-left',
  'slide-right': 'slide-from-right',
  'slide-start': 'slide-from-start',
  'slide-end': 'slide-from-end',
  'flip-up': 'flip-from-below',
  'flip-down': 'flip-from-above',
  'wipe-up': 'wipe-from-below',
  'wipe-down': 'wipe-from-above',
};

export const resolveFullPreset = makeResolver(
  fullPresets,
  fullAliases,
  ' Check the spelling — this bundle has every preset glint ships.',
);
