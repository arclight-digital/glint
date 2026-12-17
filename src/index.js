/**
 * @arclux/glint — core entry.
 *
 * Fade and directional fade presets, reveal-on-enter. Import
 * `@arclux/glint/full` instead if you want scale, blur, slide, flip, rotate
 * and wipe.
 *
 *   import { init } from '@arclux/glint';
 *   import '@arclux/glint/glint.css';   // optional
 *
 *   init();
 */

import { createEngine } from './engine.js';
import { resolveCorePreset } from './presets.js';

export { DEFAULTS } from './options.js';
export { EASINGS, spring } from './easing.js';
export { corePresets, coreAliases } from './presets.js';
export { supportsCssTier } from './engine.js';

/**
 * Reveal everything matching `selector`, right now, with no animation. Used
 * as the failure path, and exported because it is occasionally what you want
 * from a test or an error boundary.
 *
 * @param {ParentNode} [scope]
 * @param {string} [selector]
 */
export function revealAll(
  scope = typeof document !== 'undefined' ? document : null,
  selector = '[data-reveal]',
) {
  if (!scope) return;
  for (const el of scope.querySelectorAll(selector)) {
    if (
      typeof el.getAnimations === 'function' &&
      (el.hasAttribute('data-glint-engine') || el.getAttribute('data-glint-state') === 'pending')
    ) {
      for (const animation of el.getAnimations()) animation.cancel();
    }
    el.setAttribute('data-glint-state', 'revealed');
    el.style.removeProperty('opacity');
    el.style.removeProperty('transform');
    el.style.removeProperty('transform-origin');
    el.style.removeProperty('filter');
    el.style.removeProperty('clip-path');
  }
  const doc = scope.ownerDocument ?? scope;
  const root = doc?.documentElement;
  if (root) {
    clearTimeout(root._glintArm);
    root._glintArm = null;
    root.removeAttribute('data-glint-arm');
  }
}

/**
 * Start revealing.
 *
 * Safe to call before or after hydration, and safe to call twice — an element
 * already owned by a running instance is left alone.
 *
 * If anything in here throws, every candidate element is revealed and the
 * error is re-reported to the console rather than swallowed. A broken glint
 * must degrade to no glint, not to a blank page.
 *
 * @param {Partial<import('../types/index.d.ts').GlintOptions>} [options]
 * @returns {import('../types/index.d.ts').GlintController}
 */
export function init(options = {}) {
  return start(options, resolveCorePreset);
}

/** Run `fn`, falling back to `orElse` if it throws. */
function safe(fn, orElse) {
  try {
    return fn();
  } catch {
    return orElse;
  }
}

/** @internal shared by the core and full entries. */
export function start(options, resolvePreset) {
  try {
    const engine = createEngine(options, resolvePreset);
    engine.start();
    return engine;
  } catch (error) {
    // The rescue must not depend on the input that just failed. A malformed
    // `selector` is one of the few things that can throw in here, and passing
    // it straight back to querySelectorAll would throw a second time and
    // leave the page exactly as broken as doing nothing.
    const fallbackDoc = typeof document !== 'undefined' ? document : null;
    const scope = safe(() => options?.document ?? fallbackDoc, fallbackDoc);
    if (scope) {
      if (!safe(() => (revealAll(scope, options?.selector), true), false)) {
        safe(() => (revealAll(scope), true), false);
      }
    }
    console.error('[glint] init failed; all content revealed.', error);
    return {
      start() {},
      refresh() {},
      reveal() {},
      revealAll() {},
      destroy() {},
      elements: [],
    };
  }
}

/** Per-document expiry timers, so re-arming replaces rather than stacks. */
const armTimers = new WeakMap();

function armTimeoutMs(timeout) {
  const n = Number(timeout);
  return Number.isFinite(n) && n > 0 ? n : 3000;
}

/**
 * Arm the pre-hide again, at runtime.
 *
 * `armSnippet()` covers the first paint of a full page load and cannot cover
 * anything else: it runs once, and a soft navigation never re-runs it. Without
 * this, an Astro or Turbo site gets a flash-free entry page and a first-frame
 * flash on every page after it.
 *
 * Call it immediately before the swap, and the content the router parses next
 * is hidden before it paints. The next `refresh()` — or the `init()` on the
 * new page — disarms it once the JS tier has taken the hidden state over.
 *
 * The self-expiry is kept for the same reason the snippet has one: nothing
 * that hides content is allowed to depend on a later call arriving. If the
 * navigation is abandoned, or glint is destroyed and never restarted, the
 * attribute comes off on its own and the page is readable.
 *
 * @param {number} [timeout=3000] ms before the pre-hide releases itself
 * @param {Document} [doc]
 */
export function arm(timeout = 3000, doc = typeof document !== 'undefined' ? document : null) {
  const root = doc?.documentElement;
  if (!root) return;
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
  // Same question the snippet asks. Reduced motion reveals instantly, so
  // there is no entrance to hide the first frame of.
  if (win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  root.setAttribute('data-glint-arm', '');
  clearTimeout(root._glintArm);
  clearTimeout(armTimers.get(root));
  const id = setTimeout(() => {
    root._glintArm = null;
    root.removeAttribute('data-glint-arm');
  }, armTimeoutMs(timeout));
  root._glintArm = id;
  armTimers.set(root, id);
}

/**
 * An inline `<head>` script that removes the first-frame flash.
 *
 * Drop the returned string into a `<script>` in the document head, above the
 * stylesheet — or as the first child of `<body>`, which is equally correct and
 * reachable from a page whose head belongs to a shared layout. It arms the
 * pre-hide rule in `glint.css` — and sets a timer to disarm it. If glint never
 * loads, if the bundle 404s, if the script throws on a browser you did not
 * test, the attribute comes off by itself and the page is readable. That
 * expiry is the whole point; do not hand-roll this without one.
 *
 * It runs once, on a full page load. Use `arm()` to cover soft navigations.
 *
 * @param {number} [timeout=3000] ms before the pre-hide releases itself
 * @returns {string} JavaScript source, safe to inline
 */
export function armSnippet(timeout = 3000) {
  const ms = armTimeoutMs(timeout);
  return (
    `(function(d){var e=d.documentElement;` +
    `if(typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches)return;` +
    `e.setAttribute('data-glint-arm','');` +
    `clearTimeout(e._glintArm);` +
    `e._glintArm=setTimeout(function(){e._glintArm=null;e.removeAttribute('data-glint-arm')},${ms})` +
    `})(document)`
  );
}
