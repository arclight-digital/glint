/**
 * @arclux/glint/auto — the no-build case.
 *
 *   <script type="module" src="…/@arclux/glint/src/auto.js"></script>
 *
 * Initialises with defaults as soon as the DOM is ready, and exposes the
 * controller as `window.glint` so a script tag can still call `refresh()`.
 *
 * Options can be supplied without a build step by putting JSON on the script
 * tag itself:
 *
 *   <script type="module" src="…/auto.js" data-glint='{"stagger":60}'></script>
 */

import { init } from './index.js';

function readOptions() {
  const script = document.currentScript ?? document.querySelector('script[data-glint]');
  const raw = script?.getAttribute('data-glint');
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (error) {
    console.warn('[glint] could not parse data-glint options; using defaults.', error);
    return {};
  }
}

const options = readOptions();

function boot() {
  const controller = init(options);
  if (typeof window !== 'undefined') window.glint = controller;
  return controller;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
