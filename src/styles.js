/**
 * A constructable stylesheet for shadow-DOM consumers.
 *
 *   import { glintStyles } from '@arclux/glint/styles';
 *   shadowRoot.adoptedStyleSheets = [...shadowRoot.adoptedStyleSheets, glintStyles];
 *
 * This is not the same text as `glint.css`, and not by accident: that file is
 * anchored on `:root`, which never matches inside a shadow root. The rules
 * here are anchored on `:host-context()` where the tier needs page-level
 * state, and on the element itself otherwise.
 *
 * Motion still comes from the token tree — custom properties inherit through
 * shadow boundaries, so `--duration-enter` and `--ease-out` reach in from
 * `:root` on their own.
 */

export const glintCssText = `
@supports (animation-timeline: view()) {
  @media not (prefers-reduced-motion: reduce) {
    [data-reveal]:not([data-glint-engine], [data-glint-state='revealed']) {
      animation: glint-fade linear both;
      animation-timeline: view();
      animation-range: entry 0% entry 100%;
    }
    [data-reveal='']:not([data-glint-engine], [data-glint-state='revealed']),
    [data-reveal='fade-from-below']:not([data-glint-engine], [data-glint-state='revealed']),
    [data-reveal='fade-up']:not([data-glint-engine], [data-glint-state='revealed']) { animation-name: glint-from-below; }
    [data-reveal='fade-from-above']:not([data-glint-engine], [data-glint-state='revealed']),
    [data-reveal='fade-down']:not([data-glint-engine], [data-glint-state='revealed']) { animation-name: glint-from-above; }
    [data-reveal='fade-from-left']:not([data-glint-engine], [data-glint-state='revealed']),
    [data-reveal='fade-left']:not([data-glint-engine], [data-glint-state='revealed']) { animation-name: glint-from-left; }
    [data-reveal='fade-from-right']:not([data-glint-engine], [data-glint-state='revealed']),
    [data-reveal='fade-right']:not([data-glint-engine], [data-glint-state='revealed']) { animation-name: glint-from-right; }
    [data-reveal='fade-from-start']:not([data-glint-engine], [data-glint-state='revealed']),
    [data-reveal='fade-start']:not([data-glint-engine], [data-glint-state='revealed']) { animation-name: glint-from-start; }
    [data-reveal='fade-from-end']:not([data-glint-engine], [data-glint-state='revealed']),
    [data-reveal='fade-end']:not([data-glint-engine], [data-glint-state='revealed']) { animation-name: glint-from-end; }

    [data-reveal='fade-from-start']:dir(rtl):not([data-glint-engine], [data-glint-state='revealed']),
    [data-reveal='fade-start']:dir(rtl):not([data-glint-engine], [data-glint-state='revealed']) {
      animation-name: glint-from-end;
    }
    [data-reveal='fade-from-end']:dir(rtl):not([data-glint-engine], [data-glint-state='revealed']),
    [data-reveal='fade-end']:dir(rtl):not([data-glint-engine], [data-glint-state='revealed']) {
      animation-name: glint-from-start;
    }
  }
}

@keyframes glint-fade { from { opacity: 0; } }
@keyframes glint-from-below {
  from { opacity: 0; transform: translate3d(0, var(--reveal-distance, 24px), 0); }
}
@keyframes glint-from-above {
  from { opacity: 0; transform: translate3d(0, calc(-1 * var(--reveal-distance, 24px)), 0); }
}
@keyframes glint-from-left {
  from { opacity: 0; transform: translate3d(calc(-1 * var(--reveal-distance, 24px)), 0, 0); }
}
@keyframes glint-from-right {
  from { opacity: 0; transform: translate3d(var(--reveal-distance, 24px), 0, 0); }
}
@keyframes glint-from-start {
  from { opacity: 0; transform: translate3d(calc(-1 * var(--reveal-distance, 24px)), 0, 0); }
}
@keyframes glint-from-end {
  from { opacity: 0; transform: translate3d(var(--reveal-distance, 24px), 0, 0); }
}

@media print {
  [data-reveal] {
    animation: none !important;
    opacity: 1 !important;
    transform: none !important;
    filter: none !important;
    clip-path: none !important;
  }
}

/* Kept as separate rules: \`:host-context()\` is Chromium-only, so combining it
   with \`:host()\` in one selector list would make Safari and Firefox drop both. */
:host([data-reveal-disabled]) [data-reveal] {
  animation: none !important;
  opacity: 1 !important;
  transform: none !important;
  filter: none !important;
  clip-path: none !important;
}

:host-context([data-reveal-disabled]) [data-reveal] {
  animation: none !important;
  opacity: 1 !important;
  transform: none !important;
  filter: none !important;
  clip-path: none !important;
}

@media not (prefers-reduced-motion: reduce) {
  :host([data-glint-arm]:not([data-reveal-disabled]))
    [data-reveal]:not([data-glint-state='revealed']) {
    opacity: 0;
  }

  :host-context([data-glint-arm]:not([data-reveal-disabled]))
    [data-reveal]:not([data-glint-state='revealed']) {
    opacity: 0;
  }
}
`;

/**
 * The same rules as a `CSSStyleSheet`, ready to adopt. Falls back to `null`
 * where constructable stylesheets are unavailable — use `glintCssText` in a
 * `<style>` element there.
 *
 * @type {CSSStyleSheet|null}
 */
export const glintStyles = (() => {
  if (typeof CSSStyleSheet !== 'function') return null;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(glintCssText);
    return sheet;
  } catch {
    return null;
  }
})();
