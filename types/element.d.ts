/**
 * `<arc-reveal>` — a wrapper spelling of the data-attribute API.
 * Importing this module registers the element.
 */
export declare class ArcReveal extends HTMLElement {
  /** Reveal now, without waiting for the element to scroll into view. */
  reveal(): void;
}

declare global {
  interface HTMLElementTagNameMap {
    'arc-reveal': ArcReveal;
  }
}
