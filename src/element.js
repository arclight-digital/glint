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

/**
 * One engine per document, scoped strictly to `<arc-reveal>` so importing this
 * module never hijacks plain `[data-reveal]` elements configured by the page's
 * own `init(options)` call.
 */
const engines = new WeakMap();
function engineFor(doc) {
  let shared = engines.get(doc);
  if (!shared) {
    shared = init({ document: doc, selector: 'arc-reveal[data-reveal]' });
    engines.set(doc, shared);
  }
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

const STYLE_CSS = 'arc-reveal{display:block}arc-reveal[inline]{display:inline-block}';

/** `display: block` without a shadow root, injected once per document or shadow root. */
function ensureStyle(el) {
  const doc = el.ownerDocument;
  const root = el.getRootNode?.();
  if (typeof ShadowRoot === 'function' && root instanceof ShadowRoot) {
    if (root.querySelector('#arc-reveal-style')) return;
    const style = doc.createElement('style');
    style.id = 'arc-reveal-style';
    style.textContent = STYLE_CSS;
    root.prepend(style);
    return;
  }
  if (doc.getElementById('arc-reveal-style')) return;
  const style = doc.createElement('style');
  style.id = 'arc-reveal-style';
  style.textContent = STYLE_CSS;
  doc.head?.prepend(style);
}

export class ArcReveal extends HTMLElement {
  static get observedAttributes() {
    return Object.keys(ATTRS);
  }

  connectedCallback() {
    ensureStyle(this);
    // `data-reveal` must exist before the engine looks, or the element will
    // not match the selector.
    if (!this.hasAttribute('data-reveal')) {
      this.setAttribute('data-reveal', this.getAttribute('preset') || 'fade-from-below');
    }
    // Only mirror attributes that are actually set, so explicit `data-reveal-*`
    // attributes written directly on `<arc-reveal>` are preserved.
    for (const name of Object.keys(ATTRS)) {
      if (this.hasAttribute(name)) this.#mirror(name);
    }
    engineFor(this.ownerDocument).refresh(this);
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
    engineFor(this.ownerDocument).reveal(this);
  }
}

if (!customElements.get('arc-reveal')) {
  customElements.define('arc-reveal', ArcReveal);
}
