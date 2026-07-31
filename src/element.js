/**
 * `<arc-reveal>` — the ARC UI-shaped face of glint.
 *
 * Data attributes remain the real API, because reveals are applied to
 * arbitrary content and a wrapper element should never be mandatory. This
 * exists so that a page already written in ARC UI components can spell a
 * reveal the same way it spells everything else:
 *
 *   <arc-reveal preset="fade-from-below" delay="200">
 *     <arc-card>…</arc-card>
 *   </arc-reveal>
 *
 * Deliberately not a Lit element and deliberately without a shadow root:
 *
 *   - no shadow root means the children are ordinary light DOM, so the server
 *     renders the finished content with no declarative-shadow-DOM pass and no
 *     hydration step. Tier 0 holds for free.
 *   - no Lit means glint keeps its zero-dependency claim, and this module can
 *     be dropped into a page that has never heard of ARC UI.
 */

import { init } from './full.js';

/** One engine for every `<arc-reveal>` on the page, created on first use. */
let shared = null;
function engine() {
  if (!shared) shared = init();
  return shared;
}

const ATTRS = {
  preset: 'data-reveal',
  mode: 'data-reveal-mode',
  delay: 'data-reveal-delay',
  duration: 'data-reveal-duration',
  easing: 'data-reveal-easing',
  distance: 'data-reveal-distance',
  threshold: 'data-reveal-threshold',
  margin: 'data-reveal-margin',
  stagger: 'data-reveal-stagger',
  timeout: 'data-reveal-timeout',
};

/** `display: block` without a shadow root, injected once. */
function ensureStyle(doc) {
  if (doc.getElementById('arc-reveal-style')) return;
  const style = doc.createElement('style');
  style.id = 'arc-reveal-style';
  style.textContent = 'arc-reveal{display:block}arc-reveal[inline]{display:inline-block}';
  doc.head?.prepend(style);
}

export class ArcReveal extends HTMLElement {
  static get observedAttributes() {
    return Object.keys(ATTRS);
  }

  connectedCallback() {
    ensureStyle(this.ownerDocument);
    // `data-reveal` must exist before the engine looks, or the element will
    // not match the selector.
    if (!this.hasAttribute('data-reveal')) {
      this.setAttribute('data-reveal', this.getAttribute('preset') || 'fade-from-below');
    }
    for (const name of Object.keys(ATTRS)) this.#mirror(name);
    engine().refresh(this.parentNode ?? this.ownerDocument);
  }

  attributeChangedCallback(name) {
    this.#mirror(name);
  }

  #mirror(name) {
    const target = ATTRS[name];
    if (!target) return;
    const value = this.getAttribute(name);
    if (value === null) {
      if (name !== 'preset') this.removeAttribute(target);
    } else {
      this.setAttribute(target, value);
    }
  }

  /** Reveal this element now, without waiting for it to scroll into view. */
  reveal() {
    engine().reveal(this);
  }
}

if (!customElements.get('arc-reveal')) {
  customElements.define('arc-reveal', ArcReveal);
}
