/**
 * Option resolution.
 *
 * Four layers, lowest precedence first:
 *
 *   1. DEFAULTS
 *   2. CSS custom properties on the element  (--reveal-duration, …)
 *   3. the object passed to init()
 *   4. data attributes on the element        (data-reveal-duration, …)
 *
 * Layer 2 sits below init() deliberately. It is the design-system layer: a
 * token file says what motion *feels* like site-wide, and a call site that
 * bothers to pass an explicit option is being more specific than the theme.
 * Layer 4 is more specific still, because it names one element.
 */

import { resolveEasing } from './easing.js';

/** @type {Required<import('../types/index.d.ts').GlintOptions>} */
export const DEFAULTS = {
  mode: 'once',
  preset: 'fade-from-below',
  duration: 500,
  delay: 0,
  easing: 'out',
  distance: '24px',
  threshold: 0.2,
  margin: '0px 0px -10% 0px',
  stagger: 0,
  root: null,
  timeout: 3000,
  selector: '[data-reveal]',
  engine: 'auto',
  observeMutations: false,
  disabled: false,
};

/** CSS custom property → option name. */
const CSS_PROPS = {
  '--reveal-duration': 'duration',
  '--reveal-delay': 'delay',
  '--reveal-easing': 'easing',
  '--reveal-distance': 'distance',
  '--reveal-stagger': 'stagger',
};

/** data attribute suffix → option name. `data-reveal` itself is the preset. */
const DATA_ATTRS = {
  'reveal-mode': 'mode',
  'reveal-duration': 'duration',
  'reveal-delay': 'delay',
  'reveal-easing': 'easing',
  'reveal-distance': 'distance',
  'reveal-threshold': 'threshold',
  'reveal-margin': 'margin',
  'reveal-stagger': 'stagger',
  'reveal-timeout': 'timeout',
};

const NUMERIC = new Set(['duration', 'delay', 'threshold', 'stagger', 'timeout']);

/**
 * Parse a time that may carry a CSS unit. Bare numbers are milliseconds,
 * because that is what the data attributes have always meant; `0.4s` and
 * `400ms` both mean 400. Anything unparseable returns undefined so the layer
 * below wins rather than the value collapsing to 0.
 *
 * @param {string|number|null|undefined} value
 * @returns {number|undefined}
 */
export function parseTime(value) {
  if (value == null || value === '') return undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  const text = String(value).trim();
  const match = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(ms|s)?$/i.exec(text);
  if (!match) return undefined;
  const n = Number.parseFloat(text);
  if (!Number.isFinite(n)) return undefined;
  return match[1]?.toLowerCase() === 's' ? n * 1000 : n;
}

/**
 * `threshold` accepts a number, or the two IntersectionObserver-ish words that
 * read better in markup.
 *
 * @param {string|number|null|undefined} value
 * @returns {number|undefined}
 */
export function parseThreshold(value) {
  if (value == null) return undefined;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : undefined;
  }
  const text = String(value).trim();
  if (text === '') return undefined;
  const lower = text.toLowerCase();
  if (lower === 'some') return 0;
  if (lower === 'all') return 1;
  const n = Number(text);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(1, Math.max(0, n));
}

function coerce(name, value) {
  if (NUMERIC.has(name)) {
    return name === 'threshold' ? parseThreshold(value) : parseTime(value);
  }
  const text = String(value).trim();
  return text === '' ? undefined : text;
}

/**
 * Read the layer-2 values off an element. One getComputedStyle call, and only
 * at the moment an element is claimed — never per frame.
 *
 * @param {Element} el
 * @returns {{ options: Record<string, unknown>, dir: 'ltr'|'rtl' }}
 */
export function readCssLayer(el) {
  const options = {};
  let dir = 'ltr';
  const view = el.ownerDocument?.defaultView;
  if (!view) return { options, dir };

  const style = view.getComputedStyle(el);
  dir = style.direction === 'rtl' ? 'rtl' : 'ltr';

  for (const [prop, name] of Object.entries(CSS_PROPS)) {
    const raw = style.getPropertyValue(prop);
    if (!raw) continue;
    const value = coerce(name, raw);
    if (value !== undefined) options[name] = value;
  }
  return { options, dir };
}

/**
 * Read the layer-4 values off an element.
 *
 * `data-reveal-stagger` is looked up on ancestors as well as the element: it
 * is declared on the list, and applies to the items.
 *
 * @param {Element} el
 * @returns {Record<string, unknown>}
 */
export function readDataLayer(el) {
  const options = {};
  const preset = el.getAttribute('data-reveal')?.trim();
  if (preset) options.preset = preset;

  for (const [attr, name] of Object.entries(DATA_ATTRS)) {
    if (!el.hasAttribute(`data-${attr}`)) continue;
    const value = coerce(name, el.getAttribute(`data-${attr}`));
    if (value !== undefined) options[name] = value;
  }

  if (options.stagger === undefined) {
    const group = el.parentElement?.closest('[data-reveal-stagger]');
    if (group) {
      const value = parseTime(group.getAttribute('data-reveal-stagger'));
      if (value !== undefined) options.stagger = value;
    }
  }
  return options;
}

/** Non-string options passed straight through from `init()`. */
const PASSTHROUGH = new Set(['root', 'observeMutations', 'disabled', 'document', 'selector']);

/**
 * Normalise the layer-3 (`init()`) options so CSS time strings, threshold
 * keywords, and explicit `undefined` keys behave the same as the other layers.
 *
 * @param {Partial<typeof DEFAULTS>} globals
 * @returns {Record<string, unknown>}
 */
function normalizeGlobals(globals) {
  const out = {};
  if (!globals) return out;
  for (const [name, raw] of Object.entries(globals)) {
    if (raw === undefined) continue;
    if (PASSTHROUGH.has(name)) {
      out[name] = raw;
      continue;
    }
    const value = coerce(name, raw);
    if (value !== undefined) out[name] = value;
  }
  return out;
}

/**
 * Compose all four layers for one element.
 *
 * @param {Element} el
 * @param {Partial<typeof DEFAULTS>} globals
 * @returns {typeof DEFAULTS & { dir: 'ltr'|'rtl' }}
 */
export function resolveOptions(el, globals) {
  const { options: css, dir } = readCssLayer(el);
  const resolved = { ...DEFAULTS, ...css, ...normalizeGlobals(globals), ...readDataLayer(el) };
  resolved.easing = resolveEasing(resolved.easing);
  resolved.dir = dir;
  return resolved;
}

/**
 * The stagger group an element belongs to: the nearest ancestor that declares
 * one, falling back to the element's parent (including a shadow root) so that
 * a global `stagger` option still groups siblings rather than the whole page.
 *
 * @param {Element} el
 * @returns {Node|null}
 */
export function staggerGroupOf(el) {
  return el.parentElement?.closest('[data-reveal-stagger]') ?? el.parentElement ?? el.parentNode;
}
