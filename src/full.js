/**
 * @arclux/glint/full — every preset.
 *
 * Same API as the core entry. The only difference is which preset names
 * resolve, so a page that uses `zoom-in` or `blur-in` imports from here.
 */

import { start } from './index.js';
import { resolveFullPreset } from './presets-full.js';

export { DEFAULTS } from './options.js';
export { EASINGS, spring } from './easing.js';
export { fullPresets, fullAliases } from './presets-full.js';
export { supportsCssTier } from './engine.js';
export { arm, armSnippet, revealAll } from './index.js';

/**
 * @param {Partial<import('../types/index.d.ts').GlintOptions>} [options]
 * @returns {import('../types/index.d.ts').GlintController}
 */
export function init(options = {}) {
  return start(options, resolveFullPreset);
}
