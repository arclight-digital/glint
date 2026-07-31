import type { EasingName } from './index.js';

export declare const EASINGS: Record<EasingName, string>;

export declare function spring(config?: {
  stiffness?: number;
  damping?: number;
  mass?: number;
  velocity?: number;
  samples?: number;
}): { easing: string; duration: number };

export declare function resolveEasing(value: string): string;
