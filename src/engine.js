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

/**
 * Every live engine registers its stamp here, so that `data-glint-engine` can
 * be read as two different things: a stamp whose owner is in this set belongs
 * to a running instance and is off limits, and one whose owner is absent is a
 * corpse left by an instance that has since been destroyed.
 *
 * The distinction matters because frameworks cache DOM. Turbo snapshots the
 * page before it renders the next one and restores that copy on a back
 * navigation — stamp, `data-glint-state="pending"`, inline `opacity: 0` and
 * all. Without this the restored element looks owned, every later `init()`
 * steps around it, and nothing is left alive to un-hide it.
 */
const LIVE = new Set();

/* A per-load token, so that two copies of glint on one page (a duplicated
   install, a vendored build alongside a bundled one) cannot mistake each
   other's stamps for their own dead ones. The `js-` prefix is kept so that
   `[data-glint-engine^="js"]` still selects what it always did. */
const TOKEN = Math.random().toString(36).slice(2, 8);
let engineSeq = 0;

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
  /**
   * Ownership is held weakly. A strong set of every element ever claimed
   * would pin the whole DOM for the lifetime of the page — which on a
   * long-lived SPA that mounts and unmounts revealed content is a leak of
   * everything it has ever shown. Only elements still *pending* are held
   * strongly, because those are the ones `revealAll` has to be able to
   * reach, and each one leaves the set the moment it is revealed.
   */
  const owned = new WeakSet();
  /** @type {Set<Element>} */
  const pending = new Set();
  /** @type {Set<() => void>} */
  const teardown = new Set();

  /** This instance's stamp. Registered live for as long as it is running. */
  const stamp = `js-${TOKEN}-${++engineSeq}`;
  LIVE.add(stamp);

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
    pending.delete(el);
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
    pending.add(el);
    record.animation?.cancel();
    record.animation = null;
    applyHidden(el, record.hidden);
    el.setAttribute(STATE, 'pending');
  }

  function revealAll() {
    for (const el of [...pending]) {
      const record = records.get(el);
      if (record && record.state !== 'revealed') {
        record.state = 'revealed';
        revealNow(el);
      }
      pending.delete(el);
    }
  }

  /**
   * Let go of an element entirely: reveal it, stop observing it, drop the
   * strong reference. Unlike `reveal`, this unobserves even in `mode: repeat`,
   * because the caller has established there is nothing left to repeat for.
   */
  function release(el) {
    pending.delete(el);
    const record = records.get(el);
    if (!record) return;
    if (record.state !== 'revealed') {
      record.state = 'revealed';
      revealNow(el);
    }
    clearTimeout(record.timer);
    record.timer = null;
    record.observer?.unobserve(el);
    unwatchProximity(el, record);
  }

  /**
   * Drop pending elements that have left the document.
   *
   * A soft navigation removes the old page's DOM without telling anyone. The
   * elements it takes with it are still in `pending` and still observed, and
   * IntersectionObserver holds its targets strongly — so without this they
   * accumulate for the lifetime of the tab, one page's worth per navigation.
   * The forced-reveal ceiling does not catch them either: it arms on
   * proximity, and a detached element's observer never fires again.
   *
   * They are revealed rather than merely dropped. A router that re-attaches
   * the same node later must not find it holding an inline `opacity: 0` that
   * nothing is left to remove.
   */
  function dropDetached() {
    if (!pending.size) return;
    for (const el of [...pending]) {
      if (!el.isConnected) release(el);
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
   *
   * Always against the viewport, never against a configured `root`. "Has the
   * reader got near this?" is a viewport question: for content inside a
   * scrolling panel the thing to ask about is the panel. Using the custom root
   * here would also be unobservable — the clipping ancestor of an element in a
   * scroll container is usually that container, and IntersectionObserver
   * ignores a target that is not a descendant of its root, so the callback
   * would never fire and the ceiling would never arm.
   */
  function proximityObserver() {
    let observer = proximity.get(null);
    if (!observer) {
      observer = new IntersectionObserver(onNear, {
        root: null,
        rootMargin: '100% 0px 100% 0px',
        threshold: 0,
      });
      proximity.set(null, observer);
    }
    return observer;
  }

  /**
   * Elements waiting on each proximity target.
   *
   * An entry's *presence* is what records that the target is being observed,
   * so the map and the observer have to be kept in step in both directions:
   * an entry left behind after its last element has gone reads as "already
   * observed" and suppresses the `observe` call that would arm the next one.
   */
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

  function watchProximity(el, observer, target) {
    let group = watching.get(target);
    if (!group) {
      group = new Set();
      watching.set(target, group);
      observer.observe(target);
    }
    group.add(el);
  }

  function unwatchProximity(el, record) {
    const target = record.proximityTarget;
    const group = watching.get(target);
    if (!group) return;
    group.delete(el);
    if (group.size) return;
    // Drop the entry, not merely its contents. Leaving an empty group behind
    // makes an unobserved target indistinguishable from an observed one, and
    // the next element under the same clipping ancestor is then never
    // observed, never armed, and — if it is one that can never intersect —
    // never revealed. Emptying the group and unobserving are one act.
    watching.delete(target);
    record.proximity?.unobserve(target);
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
        // Note there is no "was it on screen at init" case here. `commit`
        // settles those before it hides anything, because by the time this
        // callback runs the hidden frame has already been painted.
        arriving.push(el);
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

  /**
   * Claiming is split in two because it would otherwise thrash layout.
   *
   * Working out what to do with an element reads style and geometry;
   * acting on it writes attributes and inline styles. Interleaving those
   * per element forces the browser to recompute layout once per element —
   * on a page with a couple of hundred reveals, that is a couple of
   * hundred synchronous reflows before the first frame. So `plan` reads
   * for everything first, and only then does `commit` write.
   */
  function plan(el) {
    if (destroyed || owned.has(el)) return null;
    if (el.hasAttribute(ENGINE)) {
      // Owned by another *running* engine. init() is idempotent, and two
      // inits must not both hide the same element.
      if (LIVE.has(el.getAttribute(ENGINE))) return null;
      // Owned by nothing at all: adopt it rather than stepping around it.
      adoptOrphan(el);
    }
    // Something already revealed it — a previous init, or a bfcache restore
    // that brought the attribute back with the DOM. Do not re-hide it.
    if (el.getAttribute(STATE) === 'revealed') return { el, settled: true };

    const options = resolveOptions(el, globals);
    if (engineFor(options) === 'css') return null;

    const preset = resolvePreset(options.preset);
    // An unknown preset must not mean an invisible element.
    if (!preset) return { el, settled: true };

    const hidden = preset({ distance: options.distance, dir: options.dir });
    const animated = {};
    const statics = {};
    for (const [prop, value] of Object.entries(hidden)) {
      if (prop in NATURAL) animated[prop] = value;
      else statics[prop] = value;
    }

    const rootEl = rootFor(options);

    return {
      el,
      settled: false,
      record: {
        state: 'pending',
        options,
        hidden,
        animated,
        statics,
        observer: mainObserver(options, rootEl),
        proximity: proximityObserver(),
        proximityTarget: clipAncestorOf(el) ?? el,
        group: staggerGroupOf(el),
        // Measured synchronously, rather than inferred from the observer's
        // first callback. The callback is a frame or more away, and anything
        // scrolled to in that window would otherwise be mistaken for content
        // that was on screen when the page loaded.
        onScreenAtInit: initialScan && onScreen(el),
        seen: false,
        timer: null,
        animation: null,
      },
    };
  }

  function commit(planned) {
    const { el, settled, record } = planned;
    owned.add(el);
    el.setAttribute(ENGINE, stamp);

    if (settled) {
      records.set(el, { state: 'revealed', options: DEFAULTS, hidden: {} });
      el.setAttribute(STATE, 'revealed');
      return;
    }

    records.set(el, record);
    el.setAttribute(STATE, 'pending');

    if (!shouldAnimate()) {
      // Reduced motion, or the kill switch. The element is claimed so the CSS
      // tier stays off it, and then immediately settled. It is never hidden.
      record.state = 'revealed';
      revealNow(el);
      return;
    }

    // Already on screen, on a page entered part-way down: it is simply there,
    // and there is no entrance to play. Settled here, before anything is
    // written, rather than from the observer callback — the callback is a
    // frame or more away, and an element hidden in the meantime is *painted*
    // hidden. The reader sees content they were already looking at blink out
    // and back in. `plan` measured this synchronously for exactly this reason;
    // acting on it any later throws that away.
    if (record.onScreenAtInit && landedDeep) {
      record.state = 'revealed';
      revealNow(el);
      return;
    }

    pending.add(el);
    applyHidden(el, record.hidden);
    // Proximity first, and unconditionally: it is what arms the ceiling, and
    // the ceiling is what makes the wait below safe to enter.
    watchProximity(el, record.proximity, record.proximityTarget);
    observeWhenUpgraded(el, record);
  }

  /**
   * Start watching for the entrance — but not before the element is a real
   * element.
   *
   * An un-upgraded custom element is usually being held at `opacity: 0` by its
   * own FOUC guard; `arc-*:not(:defined) { opacity: 0 }` is the standard shape
   * of it. Revealing into that is worse than not revealing at all. A WAAPI
   * animation composites above author CSS, so the entrance *overrides* the
   * guard and fades in unstyled light DOM — and then, the moment the animation
   * is released and glint correctly leaves no residue behind, the guard
   * reasserts and the content the reader was just shown vanishes again until
   * the definition lands. Every part of that is behaving correctly on its own,
   * and the composition still shows content a stylesheet was deliberately
   * hiding and then takes it back.
   *
   * So the entrance waits for the definition. The wait is not a promise to
   * reveal — `whenDefined` never settles for a tag nobody registers — which is
   * why the proximity watch is left running: the forced-reveal ceiling still
   * arms, still fires, and still releases the element with no inline state on
   * it, exactly as if glint had never touched it. The stylesheet is then the
   * only thing deciding, which is the correct answer to "who owns this".
   *
   * Scoped to the element itself, deliberately. A plain wrapper around
   * un-upgraded children has a resting opacity of 1 and is safe to animate;
   * its children come in under their own guard when they upgrade. Deferring on
   * any un-upgraded *descendant* would stall a whole page's reveals on one
   * slow definition.
   */
  function observeWhenUpgraded(el, record) {
    const tag = el.localName;
    const registry = win.customElements;
    const observe = () => {
      // The definition can take longer to arrive than the element takes to be
      // revealed some other way — the ceiling, a focusin, the kill switch.
      if (destroyed || record.state === 'revealed') return;
      record.observer.observe(el);
    };
    if (!tag.includes('-') || !registry || registry.get(tag)) {
      observe();
      return;
    }
    // `whenDefined` rejects on a name that is not a valid custom element name.
    // Nothing is going to upgrade it, so treat it as the plain element it is.
    registry.whenDefined(tag).then(observe, observe);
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
        // The composed path, not the target. A focusin from inside a shadow
        // root arrives retargeted to the host, so `closest()` on the target
        // walks the wrong tree and finds nothing — leaving focus sitting on
        // something invisible, which is the one thing this listener exists to
        // prevent.
        const path =
          typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
        for (const node of path) {
          if (node?.nodeType !== 1) continue;
          if (owned.has(node) && node.getAttribute(STATE) === 'pending') {
            reveal(node, { instant: true });
            return;
          }
        }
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

    // The kill switch is a live control, not a startup flag. Without this it
    // would only be consulted when an element next reveals — so anything
    // already hidden would stay hidden until it happened to be scrolled to,
    // unless glint.css was loaded to override it. Someone toggling a motion
    // preference expects the page to settle immediately.
    if (typeof MutationObserver === 'function') {
      const kill = new MutationObserver(() => {
        if (isDisabled()) revealAll();
      });
      kill.observe(root, { attributes: true, attributeFilter: [DISABLED] });
      teardown.add(() => kill.disconnect());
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

  /**
   * Normalise an element stamped by an engine that no longer exists, so that
   * it can be claimed as if it were fresh.
   *
   * The inline properties go too, not just the attributes: the dead instance
   * may have been mid-reveal with a different preset, and a leftover `filter`
   * or `clip-path` this instance never set is one it would never think to
   * clear. An element already marked revealed is left alone — it is visible,
   * and the check below will settle it.
   */
  function adoptOrphan(el) {
    el.removeAttribute(ENGINE);
    if (el.getAttribute(STATE) === 'revealed') return;
    el.removeAttribute(STATE);
    for (const prop of Object.keys(NATURAL)) el.style.removeProperty(prop);
  }

  /** Last resort for a single element: strip anything that could hide it. */
  function rescue(el) {
    try {
      el.setAttribute(STATE, 'revealed');
      for (const prop of Object.keys(NATURAL)) el.style.removeProperty(prop);
    } catch {
      /* nothing further to try */
    }
  }

  function refresh(within) {
    if (destroyed) return;
    // Claiming new content is exactly when old content tends to have just
    // been swapped out, so this is the natural place to sweep.
    dropDetached();
    const scope = within ?? doc;
    const found = scope.querySelectorAll(globals.selector ?? DEFAULTS.selector);

    const planned = [];
    for (const el of found) {
      try {
        const result = plan(el);
        if (result) planned.push(result);
      } catch {
        // One bad element is not allowed to take the page with it.
        rescue(el);
      }
    }
    for (const result of planned) {
      try {
        commit(result);
      } catch {
        rescue(result.el);
      }
    }

    // Whatever armed the pre-hide — `armSnippet()` on a full load, `arm()`
    // before a soft navigation — has done its job: from here the JS tier owns
    // the hidden state. Disarming here rather than in `start()` is what lets a
    // long-lived engine cover a swap it was never restarted for.
    if (root.hasAttribute(ARM)) root.removeAttribute(ARM);
  }

  function observeMutations() {
    const observer = new MutationObserver((mutations) => {
      let removed = false;
      for (const mutation of mutations) {
        if (mutation.removedNodes.length) removed = true;
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches?.(globals.selector ?? DEFAULTS.selector)) {
            const result = plan(node);
            if (result) commit(result);
          }
          refresh(node);
        }
      }
      // A removal with nothing added alongside it — a router tearing the old
      // page down before fetching the next one — reaches no `refresh`, so it
      // needs sweeping here.
      if (removed) dropDetached();
    });
    observer.observe(doc.body ?? doc, { childList: true, subtree: true });
    teardown.add(() => observer.disconnect());
  }

  function destroy() {
    destroyed = true;
    LIVE.delete(stamp);
    for (const observer of observers.values()) observer.disconnect();
    for (const observer of proximity.values()) observer.disconnect();
    observers.clear();
    proximity.clear();
    for (const fn of teardown) fn();
    teardown.clear();
    revealAll();
    // Hand the elements back. They keep `data-glint-state="revealed"`, which
    // is what stops the CSS tier from picking them up and animating something
    // that is already on screen.
    //
    // Only this instance's own stamps: a sibling engine that is still running
    // needs its claims left intact, or the CSS tier picks up elements it is
    // holding hidden and animates them out from under it.
    for (const el of doc.querySelectorAll(`[${ENGINE}="${stamp}"]`)) {
      el.removeAttribute(ENGINE);
    }
  }

  function start() {
    installListeners();
    refresh();
    initialScan = false;
    if (globals.observeMutations) observeMutations();
  }

  return {
    start,
    refresh,
    reveal: (el) => reveal(el, { instant: true }),
    revealAll,
    destroy,
    /** Elements still waiting to be revealed. */
    get elements() {
      return [...pending];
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
