import type { Preset } from './index.js';

export declare const corePresets: Record<string, Preset>;
export declare const coreAliases: Record<string, string>;
export declare function makeResolver(
  presets: Record<string, Preset>,
  aliases: Record<string, string>,
  hint?: string,
): (name: string) => Preset | undefined;
export declare const resolveCorePreset: (name: string) => Preset | undefined;
