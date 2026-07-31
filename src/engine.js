/**
 * The JS tier.
 *
 * The one invariant this file exists to hold: **an element that glint has
 * touched always ends up visible.** Every early return, every catch, every
 * timeout leads to `revealNow`. There is no code path that hides an element
 * without also owning the promise to un-hide it.
 *
 * That is why nothing is hidden in the stylesheet. The revealed state is the
 * document's natural state; the hidden state is applied at runtime, by the
 * same code that is going to take it away again.
 */

import { DEFAULTS, resolveOptions, staggerGroupOf } from './options.js';

const ENGINE = 'data-glint-engine';
const STATE = 'data-glint-state';
const ARM = 'data-glint-arm';
const DISABLED = 'data-reveal-disabled';

/** Where each animated property lands when the element is revealed. */
const NATURAL = {
  opacity: 1,
  transform: 'none',
  filter: 'none',
  // `none` is not interpolable with an inset(), so the resting value is spelled
  // as the equivalent full-area inset instead.
  'clip-path': 'inset(0 0 0 0)',
};

/** True when the browser can run the CSS tier on its own. */
export function supportsCssTier() {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('animation-timeline', 'view()')
  );
}

/**
 * @param {Partial<typeof DEFAULTS>} userOptions
 * @param {(name: string) => import('./presets.js').Preset | undefined} resolvePreset
 */
export function createEngine(userOptions = {}, resolvePreset) {
  const globals = { ...userOptions };
  const doc = globals.document ?? document;
  const win = doc.defaultView ?? window;
  const root = doc.documentElement;

  /** @type {Map<string, IntersectionObserver>} */
  const observers = new Map();
  /** @type {Map<Element|null, IntersectionObserver>} */
  const proximity = new Map();
  /** @type {WeakMap<Element, Record<string, any>>} */
  const records = new WeakMap();
  /** @type {Set<Element>} */
  const claimed = new Set();
  /** @type {Set<() => void>} */
  const teardown = new Set();

  const cssTier = supportsCssTier();
  let motionQuery = null;
  let destroyed = false;

  /* Whether the page was entered part-way down — a hash link, or a restored
     scroll position. If so, whatever is already on screen should simply be
     there, not perform an entrance the user did not scroll to trigger. */
  const landedDeep = Boolean(win.location?.hash || win.scrollY > 0 || root.scrollTop > 0);
  let initialScan = true;

  /* ── preferences ───────────────────────────────────────────────────────── */

  function prefersReducedMotion() {
    if (!motionQuery && typeof win.matchMedia === 'function') {
      motionQuery = win.matchMedia('(prefers-reduced-motion: reduce)');
      const onChange = () => {
        // Toggled to `reduce` mid-session: settle everything outstanding right
        // now. Toggled away: nothing to do, later elements will animate.
        if (motionQuery.matches) revealAll();
      };
      if (motionQuery.addEventListener) {
        motionQuery.addEventListener('change', onChange);
        teardown.add(() => motionQuery.removeEventListener('change', onChange));
      }
    }
    return Boolean(motionQuery?.matches);
  }

  /** Read fresh every time, so a consumer's own motion toggle takes effect. */
  function isDisabled() {
    return globals.disabled === true || root.hasAttribute(DISABLED);
  }

  function shouldAnimate() {
    return !isDisabled() && !prefersReducedMotion();
  }

  /* ── hiding and revealing ──────────────────────────────────────────────── */

  function applyHidden(el, hidden) {
    for (const [prop, value] of Object.entries(hidden)) {
      el.style.setProperty(prop, String(value));
    }
  }

  function clearHidden(el, hidden) {
    for (const prop of Object.keys(hidden)) el.style.removeProperty(prop);
  }

  /**
   * Reveal with no animation. This is the safety valve, and it is deliberately
   * the simplest function in the file: drop the inline styles, mark it done.
   */
  function revealNow(el) {
    const record = records.get(el);
    if (record) {
      clearTimeout(record.timer);
      record.timer = null;
      record.animation?.cancel();
      record.animation = null;
      if (record.hidden) clearHidden(el, record.hidden);
    }
    el.setAttribute(STATE, 'revealed');
  }

  function revealAnimated(el, record, extraDelay) {
    const { options, hidden, animated, statics } = record;

    if (!shouldAnimate() || typeof el.animate !== 'function') {
      revealNow(el);
      return;
    }

    for (const [prop, value] of Object.entries(statics)) {
      el.style.setProperty(prop, String(value));
    }

    const to = {};
    for (const prop of Object.keys(animated)) to[prop] = NATURAL[prop];

    let animation;
    try {
      animation = el.animate([animated, to], {
        duration: Math.max(0, options.duration),
        delay: Math.max(0, options.delay + extraDelay),
        easing: options.easing,
        fill: 'both',
      });
    } catch {
      revealNow(el);
      return;
    }

    record.animation = animation;
    const settle = () => {
      // Order matters: drop the inline hidden state *before* releasing the
      // animation's fill, or the element flashes back to hidden for a frame.
      clearHidden(el, hidden);
      for (const prop of Object.keys(statics)) el.style.removeProperty(prop);
      animation.cancel();
      record.animation = null;
      el.setAttribute(STATE, 'revealed');
    };
    animation.addEventListener('finish', settle, { once: true });
    // A cancel that we did not initiate (element removed and re-added, another
    // library clearing animations) must not leave the element hidden.
    animation.addEventListener(
      'cancel',
      () => {
        if (record.animation === animation) revealNow(el);
      },
      { once: true },
    );
  }

  function reveal(el, { instant = false, extraDelay = 0 } = {}) {
    const record = records.get(el);
    if (!record || record.state === 'revealed') return;
    record.state = 'revealed';
    clearTimeout(record.timer);
    record.timer = null;

    if (instant) revealNow(el);
    else revealAnimated(el, record, extraDelay);

    if (record.options.mode !== 'repeat') {
      record.observer?.unobserve(el);
      unwatchProximity(el, record);
    }
  }

  /** Re-hide for `mode: repeat`. Only ever from a fully settled element. */
  function rehide(el) {
    const record = records.get(el);
    if (!record || record.state !== 'revealed' || !shouldAnimate()) return;
    record.state = 'pending';
    record.animation?.cancel();
    record.animation = null;
    applyHidden(el, record.hidden);
    el.setAttribute(STATE, 'pending');
  }

  function revealAll() {
    for (const el of claimed) {
      const record = records.get(el);
      if (record && record.state !== 'revealed') {
        record.state = 'revealed';
        revealNow(el);
      }
    }
  }

  /* ── observation ───────────────────────────────────────────────────────── */

  function rootFor(options) {
    if (!options.root) return null;
    return typeof options.root === 'string' ? doc.querySelector(options.root) : options.root;
  }

  function mainObserver(options, rootEl) {
    const key = `${options.threshold}|${options.margin}|${rootEl ? cssPath(rootEl) : ''}`;
    let observer = observers.get(key);
    if (!observer) {
      observer = new IntersectionObserver(onIntersect, {
        root: rootEl,
        rootMargin: options.margin,
        threshold: options.threshold,
      });
      observers.set(key, observer);
    }
    return observer;
  }

  /**
   * A second, much looser observer whose only job is to say "the user has
   * scrolled near this thing." It is what arms the forced-reveal timeout.
   *
   * Arming the timeout at observe time instead would force-reveal every
   * element on a long page three seconds after load, which is the bug this
   * indirection exists to avoid: the ceiling should catch elements that
   * *cannot* intersect, not ones the reader simply has not reached yet.
   *
   * It watches the element's nearest clipping ancestor rather than the element
   * itself, because the case being defended against is precisely an element
   * hidden inside `overflow: hidden` — and IntersectionObserver clips a target
   * by its ancestors' overflow, so such an element never reports as
   * intersecting no matter how large a rootMargin it is given. The ancestor,
   * which is on screen, does.
   */
  function proximityObserver(rootEl) {
    let observer = proximity.get(rootEl ?? null);
    if (!observer) {
      observer = new IntersectionObserver(onNear, {
        root: rootEl,
        rootMargin: '100% 0px 100% 0px',
        threshold: 0,
      });
      proximity.set(rootEl ?? null, observer);
    }
    return observer;
  }

  /** Elements waiting on each proximity target. */
  const watching = new WeakMap();

  /** Is the element in the viewport right now? */
  function onScreen(el) {
    const box = el.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) return false;
    const height = win.innerHeight || root.clientHeight;
    const width = win.innerWidth || root.clientWidth;
    return box.top < height && box.bottom > 0 && box.left < width && box.right > 0;
  }

  function clipAncestorOf(el) {
    let node = el.parentElement;
    while (node && node !== root) {
      const style = win.getComputedStyle(node);
      if (
        style.overflow !== 'visible' ||
        style.contentVisibility === 'auto' ||
        style.display === 'none'
      ) {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  }

  function watchProximity(el, observer) {
    const target = clipAncestorOf(el) ?? el;
    let group = watching.get(target);
    if (!group) {
      group = new Set();
      watching.set(target, group);
      observer.observe(target);
    }
    group.add(el);
    return target;
  }

  function unwatchProximity(el, record) {
    const group = watching.get(record.proximityTarget);
    if (!group) return;
    group.delete(el);
    if (!group.size) record.proximity?.unobserve(record.proximityTarget);
  }

  function armTimeout(el) {
    const record = records.get(el);
    if (!record || record.timer || record.state === 'revealed') return;
    if (!(record.options.timeout > 0)) return;
    record.timer = setTimeout(() => {
      // Never intersected despite being within reach: clipped by an
      // `overflow: hidden` ancestor, inside a collapsed container, or
      // otherwise unreachable. Show it.
      reveal(el, { instant: true });
    }, record.options.timeout);
  }

  function onNear(entries) {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const group = watching.get(entry.target);
      if (!group) continue;
      for (const el of group) armTimeout(el);
    }
  }

  function onIntersect(entries) {
    const arriving = [];

    for (const entry of entries) {
      const el = entry.target;
      const record = records.get(el);
      if (!record) continue;

      const first = !record.seen;
      record.seen = true;

      if (entry.isIntersecting) {
        if (record.state === 'revealed') continue;
        // Already on screen at load, on a page entered part-way down: it is
        // simply there. No animation, no queued cascade.
        if (first && record.onScreenAtInit && landedDeep) {
          reveal(el, { instant: true });
        } else {
          arriving.push(el);
        }
        continue;
      }

      if (record.state === 'revealed' && record.options.mode === 'repeat') {
        rehide(el);
        continue;
      }

      // Zero-area on its very first report means it is not laid out at all —
      // `display: none` ancestor, a collapsed container, an empty wrapper. No
      // scroll will ever bring it into view, so start the clock immediately.
      if (first) {
        const box = entry.boundingClientRect;
        if (box.width === 0 && box.height === 0) armTimeout(el);
      }
    }

    if (!arriving.length) return;

    // Stagger is scoped to this batch. Six items entering together cascade;
    // six items entering one at a time as the reader scrolls each animate at
    // once, with no accumulated delay — which is the bug that leaves the
    // bottom of a long list waiting several seconds.
    arriving.sort(docOrder);
    const counters = new Map();
    for (const el of arriving) {
      const record = records.get(el);
      const step = record.options.stagger;
      let extra = 0;
      if (step > 0) {
        const group = record.group;
        const index = counters.get(group) ?? 0;
        counters.set(group, index + 1);
        extra = index * step;
      }
      reveal(el, { extraDelay: extra });
    }
  }

  function docOrder(a, b) {
    const position = a.compareDocumentPosition(b);
    if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  }

  /* ── claiming ──────────────────────────────────────────────────────────── */

  /**
   * Decide whether the JS tier should take this element, or leave it to the
   * stylesheet. `scrub` is a CSS-tier effect: binding an animation to scroll
   * position is what `animation-timeline: view()` is for, and reimplementing
   * it on a scroll handler would be slower and worse. If the browser cannot
   * do it, a scrub element is revealed once, like everything else.
   */
  function engineFor(options) {
    if (options.engine === 'js') return 'js';
    if (options.engine === 'css') return cssTier ? 'css' : 'js';
    return options.mode === 'scrub' && cssTier ? 'css' : 'js';
  }

  function claim(el) {
    if (destroyed || claimed.has(el)) return;
    // Owned by another engine instance. init() is idempotent, and two inits
    // must not both hide the same element.
    if (el.hasAttribute(ENGINE)) return;
    // Something already revealed it — a previous init, or a bfcache restore
    // that brought the attribute back with the DOM. Do not re-hide it.
    if (el.getAttribute(STATE) === 'revealed') {
      claimed.add(el);
      records.set(el, { state: 'revealed', options: DEFAULTS, hidden: {} });
      return;
    }

    const options = resolveOptions(el, globals);
    if (engineFor(options) === 'css') return;

    const preset = resolvePreset(options.preset);
    if (!preset) {
      // An unknown preset must not mean an invisible element.
      el.setAttribute(ENGINE, 'js');
      el.setAttribute(STATE, 'revealed');
      claimed.add(el);
      return;
    }

    const hidden = preset({ distance: options.distance, dir: options.dir });
    const animated = {};
    const statics = {};
    for (const [prop, value] of Object.entries(hidden)) {
      if (prop in NATURAL) animated[prop] = value;
      else statics[prop] = value;
    }

    const rootEl = rootFor(options);
    const observer = mainObserver(options, rootEl);
    const near = proximityObserver(rootEl);

    const record = {
      state: 'pending',
      options,
      hidden,
      animated,
      statics,
      observer,
      proximity: near,
      proximityTarget: null,
      group: staggerGroupOf(el),
      // Measured synchronously, rather than inferred from the observer's
      // first callback. The callback is a frame or more away, and anything
      // scrolled to in that window would otherwise be mistaken for content
      // that was on screen when the page loaded.
      onScreenAtInit: initialScan && onScreen(el),
      seen: false,
      timer: null,
      animation: null,
    };
    records.set(el, record);
    claimed.add(el);

    el.setAttribute(ENGINE, 'js');
    el.setAttribute(STATE, 'pending');

    if (!shouldAnimate()) {
      // Reduced motion, or the kill switch. The element is claimed so the CSS
      // tier stays off it, and then immediately settled. It is never hidden.
      revealNow(el);
      record.state = 'revealed';
      return;
    }

    applyHidden(el, hidden);
    observer.observe(el);
    record.proximityTarget = watchProximity(el, near);
  }

  /* ── global listeners ──────────────────────────────────────────────────── */

  function listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    teardown.add(() => target.removeEventListener(type, handler, options));
  }

  function installListeners() {
    // Focus must never land on something the reader cannot see. Tabbing into
    // a pending element reveals it instantly rather than moving focus into
    // transparent content.
    listen(
      doc,
      'focusin',
      (event) => {
        const el = event.target?.closest?.(`[${STATE}="pending"]`);
        if (el && claimed.has(el)) reveal(el, { instant: true });
      },
      true,
    );

    // Print: the stylesheet handles it for anyone who loaded glint.css, but
    // consumers using the JS tier alone get it here too.
    listen(win, 'beforeprint', revealAll);
    if (typeof win.matchMedia === 'function') {
      const print = win.matchMedia('print');
      const onPrint = (event) => event.matches && revealAll();
      print.addEventListener?.('change', onPrint);
      teardown.add(() => print.removeEventListener?.('change', onPrint));
    }

    // bfcache. The DOM comes back exactly as it left, `data-glint-state` and
    // all, so the only thing to do is pick up anything new — and specifically
    // not to re-hide what is already revealed. `claim` guards that.
    listen(win, 'pageshow', (event) => {
      if (event.persisted) refresh();
    });

    if (doc.readyState === 'loading') {
      listen(doc, 'DOMContentLoaded', () => refresh(), { once: true });
    }
  }

  /* ── public surface ────────────────────────────────────────────────────── */

  function refresh(within) {
    if (destroyed) return;
    const scope = within ?? doc;
    const found = scope.querySelectorAll(globals.selector ?? DEFAULTS.selector);
    for (const el of found) {
      try {
        claim(el);
      } catch {
        // One bad element is not allowed to take the page with it.
        try {
          el.setAttribute(STATE, 'revealed');
          el.style.removeProperty('opacity');
          el.style.removeProperty('transform');
          el.style.removeProperty('filter');
          el.style.removeProperty('clip-path');
        } catch {
          /* nothing further to try */
        }
      }
    }
  }

  function observeMutations() {
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches?.(globals.selector ?? DEFAULTS.selector)) claim(node);
          refresh(node);
        }
      }
    });
    observer.observe(doc.body ?? doc, { childList: true, subtree: true });
    teardown.add(() => observer.disconnect());
  }

  function destroy() {
    destroyed = true;
    for (const observer of observers.values()) observer.disconnect();
    for (const observer of proximity.values()) observer.disconnect();
    observers.clear();
    proximity.clear();
    for (const fn of teardown) fn();
    teardown.clear();
    revealAll();
    for (const el of claimed) el.removeAttribute(ENGINE);
    claimed.clear();
  }

  function start() {
    installListeners();
    refresh();
    initialScan = false;
    // Whatever armed the pre-hide (see `armSnippet` in index.js) has done its
    // job: from here the JS tier owns the hidden state.
    root.removeAttribute(ARM);
    if (globals.observeMutations) observeMutations();
  }

  return {
    start,
    refresh,
    reveal: (el) => reveal(el, { instant: true }),
    revealAll,
    destroy,
    get elements() {
      return [...claimed];
    },
  };
}

/** Cheap, stable-enough identity for a custom scroll root in an observer key. */
let rootId = 0;
const rootIds = new WeakMap();
function cssPath(el) {
  let id = rootIds.get(el);
  if (!id) {
    id = `root-${++rootId}`;
    rootIds.set(el, id);
  }
  return id;
}
