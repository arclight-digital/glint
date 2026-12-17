import type { GlintOptions, GlintController, Preset } from './index.js';

export type {
  CorePresetName,
  FullPresetName,
  EasingName,
  RevealMode,
  GlintOptions,
  GlintController,
  PresetContext,
  Preset,
} from './index.js';

export {
  DEFAULTS,
  EASINGS,
  spring,
  revealAll,
  supportsCssTier,
  armSnippet,
  arm,
} from './index.js';

export declare const fullPresets: Record<string, Preset>;
export declare const fullAliases: Record<string, string>;
export declare function init(options?: GlintOptions): GlintController;
