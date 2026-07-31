import type {
  GlintOptions,
  GlintController,
  Preset,
  EasingName,
} from './index.js';

export * from './index.js';

export declare const fullPresets: Record<string, Preset>;
export declare const fullAliases: Record<string, string>;
export declare function init(options?: GlintOptions): GlintController;
export declare const EASINGS: Record<EasingName, string>;
