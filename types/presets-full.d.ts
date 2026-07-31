import type { Preset } from './index.js';

export declare const fullPresets: Record<string, Preset>;
export declare const fullAliases: Record<string, string>;
export declare const resolveFullPreset: (name: string) => Preset | undefined;
