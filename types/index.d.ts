/** Where an element comes from before it is revealed. */
export type CorePresetName =
  | 'fade'
  | 'fade-from-below'
  | 'fade-from-above'
  | 'fade-from-left'
  | 'fade-from-right'
  | 'fade-from-start'
  | 'fade-from-end'
  | 'fade-in'
  | 'fade-up'
  | 'fade-down'
  | 'fade-left'
  | 'fade-right'
  | 'fade-start'
  | 'fade-end';

export type FullPresetName =
  | CorePresetName
  | 'zoom-in'
  | 'zoom-out'
  | 'rise-from-below'
  | 'rise'
  | 'zoom-up'
  | 'blur-in'
  | 'blur-from-below'
  | 'blur-up'
  | 'slide-from-below'
  | 'slide-from-above'
  | 'slide-from-left'
  | 'slide-from-right'
  | 'slide-from-start'
  | 'slide-from-end'
  | 'slide-up'
  | 'slide-down'
  | 'slide-left'
  | 'slide-right'
  | 'slide-start'
  | 'slide-end'
  | 'flip-from-below'
  | 'flip-from-above'
  | 'flip-up'
  | 'flip-down'
  | 'rotate-in'
  | 'wipe-from-below'
  | 'wipe-from-above'
  | 'wipe-up'
  | 'wipe-down';

export type EasingName = 'out' | 'standard' | 'in' | 'spring' | 'linear';

/**
 * `once`   reveal on enter, then stop watching. The default.
 * `repeat` re-hide on exit and reveal again on re-entry.
 * `scrub`  bind progress to scroll position. Handled by the CSS tier where
 *          the browser supports it, and treated as `once` where it does not —
 *          scrubbing from a scroll handler is slower and worse than not doing
 *          it, so glint does not.
 */
export type RevealMode = 'once' | 'repeat' | 'scrub';

export interface GlintOptions {
  mode?: RevealMode;
  /** Preset name, or a custom name you registered. */
  preset?: string;
  /** ms, or a CSS time string. */
  duration?: number | string;
  /** ms, or a CSS time string. */
  delay?: number | string;
  /** A name from `EASINGS`, or any CSS easing value including `linear()`. */
  easing?: EasingName | string;
  /** A CSS length, used by the travel presets. */
  distance?: string;
  /** 0–1, or `'some'` (0) / `'all'` (1). */
  threshold?: number | 'some' | 'all';
  /** IntersectionObserver rootMargin. */
  margin?: string;
  /** ms between siblings entering together. */
  stagger?: number | string;
  /** Custom scroll container, as an element or a selector. */
  root?: Element | string | null;
  /** ms (or a CSS time string) before an element that cannot intersect is revealed anyway. 0 disables. */
  timeout?: number | string;
  /** What to look for. */
  selector?: string;
  /** Force a tier. `auto` picks per element. */
  engine?: 'auto' | 'js' | 'css';
  /** Watch for inserted content. Off by default — it is a real cost. */
  observeMutations?: boolean;
  /** Reveal everything immediately and animate nothing. */
  disabled?: boolean;
  /** Alternate document, for tests and iframes. */
  document?: Document;
}

export interface GlintController {
  /** Claim any unclaimed elements, optionally within a subtree or shadow root. */
  refresh(within?: ParentNode): void;
  /** Reveal one element now, with no animation. */
  reveal(el: Element): void;
  /** Reveal everything outstanding, with no animation. */
  revealAll(): void;
  /** Stop observing, remove listeners, and reveal anything still pending. */
  destroy(): void;
  /**
   * Elements still waiting to be revealed. Revealed elements are released
   * rather than retained, so this shrinks as the reader scrolls.
   */
  readonly elements: Element[];
}

export declare const DEFAULTS: Required<
  Omit<GlintOptions, 'root' | 'document'>
> & { root: null };

export declare const EASINGS: Record<EasingName, string>;

export declare function spring(config?: {
  stiffness?: number;
  damping?: number;
  mass?: number;
  velocity?: number;
  samples?: number;
}): { easing: string; duration: number };

export declare const corePresets: Record<string, Preset>;
export declare const coreAliases: Record<string, string>;

export interface PresetContext {
  distance: string;
  dir: 'ltr' | 'rtl';
}

export type Preset = (ctx: PresetContext) => Record<string, string | number>;

export declare function init(options?: GlintOptions): GlintController;
export declare function revealAll(scope?: ParentNode, selector?: string): void;
export declare function supportsCssTier(): boolean;
export declare function armSnippet(timeout?: number): string;
export declare function arm(timeout?: number, doc?: Document): void;
