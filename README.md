# @arclux/glint

Scroll reveal that cannot hide your content.

Zero runtime dependencies. Reduced motion respected by default. CSS
scroll-driven animation used as an enhancement, never as the guarantee.

```html
<div data-reveal="fade-up">…</div>
```

```js
import { init } from '@arclux/glint';
import '@arclux/glint/glint.css'; // optional

init();
```

---

## The one thing this library is about

**The revealed state is the default.** Nothing is hidden in the stylesheet.
The hidden state is applied at runtime by the same code that has already
committed to taking it away.

Most reveal libraries ship CSS that hides elements and then rely on JavaScript
to un-hide them. That has a failure mode: a script error, a blocked CDN, a
bundle that 404s, an engine you did not test — and the page is blank. This is
not covered by `<noscript>`, which only fires when JavaScript is _disabled_,
not when it _fails_.

So glint inverts it. Every code path in the engine — every early return, every
`catch`, every timeout — leads to the element being visible. There is no path
that hides something without owning the promise to show it again.

---

## Support, honestly

CSS scroll-driven animations are **not Baseline**. Firefox has blocked them
from Baseline since September 2025; as of Firefox 152 (June 2026) they remain
behind `layout.css.scroll-driven-animations.enabled` in stable — on in Nightly,
and a named Interop 2026 priority, so it is coming, but it has not landed.

| Engine        | `animation-timeline: view()` | `animation-trigger` |
| ------------- | ---------------------------- | ------------------- |
| Chrome / Edge | 115+                         | 145/146+            |
| Safari        | 26+                          | —                   |
| Firefox       | flag only                    | —                   |

There is a lot of writing asserting this shipped everywhere in 2026. It did
not. The JavaScript path is the guaranteed path, and will be for a while.

There is also a semantic trap worth knowing about, because the two features are
not interchangeable:

- **`animation-timeline: view()` is scrubbed.** Progress is bound to scroll
  position. Scroll up and it plays backwards. Nothing is ever "done". It is a
  parallax and progress primitive.
- **`animation-trigger` is fired.** A normal time-based animation that _starts_
  when a scroll threshold is crossed and then runs on its own clock. This is
  the reveal semantic everyone actually means, and what IntersectionObserver
  has always approximated.

`animation-trigger` is the native replacement for this library. It is
Chrome-only today. When it reaches two engines, glint's JS tier becomes
deletable rather than rewritable.

---

## The tiers

|           | No modern CSS               | Modern CSS                      |
| --------- | --------------------------- | ------------------------------- |
| **No JS** | content is visible, plain   | CSS scroll-driven reveal        |
| **JS**    | JS reveal (the common path) | JS reveal; CSS tier stands down |

The tiers never fight. The moment the JS engine takes an element it stamps
`data-glint-engine="js"` on it, and every CSS-tier rule is written
`:not([data-glint-engine])`.

Hiding inside `@supports (animation-timeline: view())` is safe in a way that
hiding in a plain rule is not: that block only exists in engines where the
browser itself performs the reveal, with no script involved. And if the
timeline turns out to be inactive — the element is not in a scroll container
the timeline can attach to — the animation does not apply at all, and the
element renders in its normal, revealed state.

`mode: 'scrub'` is deliberately CSS-only. Binding progress to scroll from a
scroll handler is slower and worse than what the browser does natively, so
glint does not do it; where the engine cannot, a scrub element reveals once
like everything else.

---

## Failure modes

Each of these is a test in `test/glint.test.js`, not an aspiration.

|                             | Behaviour                                    |
| --------------------------- | -------------------------------------------- |
| JS never loads              | all content visible                          |
| JS throws during init       | all content visible, error logged            |
| JS loads late               | content visible, then animates — never blank |
| Element can never intersect | revealed after `timeout` (default 3s)        |
| Print                       | everything revealed                          |
| bfcache restore             | revealed elements stay revealed              |
| Anchor link into mid-page   | on-screen elements appear, no cascade        |
| Two `init()` calls          | second one claims nothing already owned      |
| Unknown preset name         | revealed, not hidden                         |

The fourth row is the one most libraries get wrong, and it produces
permanently invisible content. It is also subtler than it looks: arming a
timeout when an element is first observed would force-reveal an entire long
page three seconds after load. Arming it only when the element is _near the
viewport_ fixes that — but IntersectionObserver clips a target by its
ancestors' overflow, so an element hidden inside `overflow: hidden` never
reports as near no matter how large a `rootMargin` you give it. glint watches
the element's nearest **clipping ancestor** instead, which is on screen and
does report. Elements with no layout box at all (a `display: none` ancestor, a
collapsed container, a `content-visibility: auto` container that has skipped
them) are detected from their zero-area geometry and start the clock
immediately.

---

## Accessibility

- `prefers-reduced-motion: reduce` is respected **by default**. For a library
  whose entire purpose is unrequested motion, anything else is indefensible.
- Reduced motion means _reveal instantly_, never _skip the reveal_. The element
  ends up visible either way.
- The media query is watched at runtime, not just read at init. Turn it on
  mid-session and everything outstanding settles immediately.
- Focus never lands on something you cannot see: tabbing into a pending
  element reveals it instantly.
- A global kill switch, for consumers with their own motion UI:
  ```html
  <html data-reveal-disabled></html>
  ```
  or `init({ disabled: true })`. Honoured by both tiers, and re-read on every
  reveal so it can be toggled live.

---

## API

### Markup

```html
<div data-reveal="fade-up">…</div>
<div data-reveal="fade-up" data-reveal-delay="200">…</div>

<ul data-reveal-stagger="60">
  <li data-reveal="fade-up">…</li>
  <li data-reveal="fade-up">…</li>
</ul>
```

Data attributes are the real API: reveals get applied to arbitrary content, so
a wrapper component must never be mandatory.

### Options

| Option             | Default            | Notes                                      |
| ------------------ | ------------------ | ------------------------------------------ |
| `mode`             | `once`             | `once` \| `repeat` \| `scrub`              |
| `preset`           | `fade-from-below`  | see below                                  |
| `duration`         | `500`              | ms, or a CSS time                          |
| `delay`            | `0`                | ms, or a CSS time                          |
| `easing`           | `out`              | a name, or any CSS easing incl. `linear()` |
| `distance`         | `24px`             | any CSS length                             |
| `threshold`        | `0.2`              | or `some` / `all`                          |
| `margin`           | `0px 0px -10% 0px` | root margin                                |
| `stagger`          | `0`                | ms between siblings                        |
| `root`             | viewport           | element or selector                        |
| `timeout`          | `3000`             | forced-reveal ceiling; `0` disables        |
| `selector`         | `[data-reveal]`    | what to claim                              |
| `engine`           | `auto`             | `auto` \| `js` \| `css`                    |
| `observeMutations` | `false`            | a real cost; off by default                |
| `disabled`         | `false`            | reveal everything, animate nothing         |

### Precedence

Lowest to highest:

1. library defaults
2. CSS custom properties — `--reveal-duration`, `--reveal-easing`,
   `--reveal-distance`, `--reveal-delay`, `--reveal-stagger`
3. `init()` options
4. `data-reveal-*` attributes

Layer 2 sits below `init()` on purpose. It is the design-system layer: a token
file says what motion feels like site-wide, and a call site that passes an
explicit option is being more specific than the theme. Layer 4 is more specific
still, because it names one element.

### Controller

```js
const glint = init();

glint.refresh(); // claim newly added content
glint.refresh(shadowRoot); // …including inside a shadow root
glint.reveal(el); // reveal one element now, no animation
glint.revealAll(); // reveal everything outstanding
glint.destroy(); // stop, and reveal anything still pending
```

---

## Presets

Presets are named for **where the element comes from**, never for the direction
it travels.

| Name              | Alias        | Starts                     |
| ----------------- | ------------ | -------------------------- |
| `fade`            | `fade-in`    | in place                   |
| `fade-from-below` | `fade-up`    | below, rises               |
| `fade-from-above` | `fade-down`  | above, drops               |
| `fade-from-left`  | `fade-left`  | left of place, moves right |
| `fade-from-right` | `fade-right` | right of place, moves left |
| `fade-from-start` | `fade-start` | the inline start edge      |
| `fade-from-end`   | `fade-end`   | the inline end edge        |

> **Porting from Cascade:** note `fade-left` and `fade-right`. Cascade's README
> described `fadeInLeft` as entering _from the right_. Under the origin rule
> there is exactly one reading, and it is the other one. The two horizontal
> presets swap.

`fade-from-start` / `fade-from-end` are the logical pair and the ones to reach
for — they follow the element's writing direction and mirror correctly under
RTL with no second stylesheet.

`@arclux/glint/full` adds `zoom-in`, `zoom-out`, `rise-from-below`, `blur-in`,
`blur-from-below`, the four `slide-from-*` (travel with no fade), the logical
`slide-from-start` / `slide-from-end`, `flip-from-below`, `flip-from-above`,
`rotate-in`, and `wipe-from-below` / `wipe-from-above`.

---

## Motion comes from the token tree

Loaded alongside ARC UI, glint's motion is ARC UI's motion:

```css
:root {
  --reveal-duration: var(--duration-enter, 500ms);
  --reveal-easing: var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1));
}
```

`--ease-out` is the design system's entrance curve — it covers most of its
distance immediately and settles, which is what makes an entrance read as
already having been on its way rather than starting when you looked at it.
Change the curve in `shared/tokens.js`, run `pnpm generate`, and every reveal
on the site moves with it. The literals are only a fallback so that glint works
standalone.

### Springs

There is no runtime physics engine. `spring()` samples a damped harmonic
oscillator **once** and hands back a CSS `linear()` string:

```js
import { spring } from '@arclux/glint/easing';

const { easing, duration } = spring({ stiffness: 220, damping: 18 });
init({ easing, duration });
```

That string is an ordinary easing value, so it works in WAAPI, in a stylesheet,
and in the CSS tier, and costs nothing per element per frame. `linear()` is
Baseline Widely Available.

---

## Stagger

Stagger is scoped to the **batch of elements that arrive together**, not to
position in the list. Six items entering at once cascade. Six items entering
one at a time as the reader scrolls each animate immediately, with no
accumulated delay — which is the bug that leaves the bottom of a long list
waiting several seconds for its turn.

The group is the nearest ancestor with `data-reveal-stagger`, falling back to
the element's parent so a global `stagger` option groups siblings rather than
the whole page.

---

## SSR and hydration

The server renders the finished, revealed content. There is no inline hiding
style to emit and nothing to reconcile.

- `init()` is safe before or after hydration, and safe to call twice.
- Call `refresh()` for content you inserted, or pass
  `observeMutations: true` to watch for it. It is off by default because it is
  a genuine perf cost, not because it is unsupported.
- `content-visibility: auto` interacts with this: a container that has skipped
  its contents gives them no layout box, so glint sees zero-area geometry and
  starts the forced-reveal clock. They will appear — just without an entrance —
  if the container never gets rendered.

### The first-frame flash

Because nothing is hidden until the script runs, an element can be painted
visible for a frame before it is hidden. The default accepts that, because the
alternative — shipping a hidden state the stylesheet cannot itself undo — is
exactly how pages end up blank.

If you want it gone, put `armSnippet()` inline in `<head>`:

```js
import { armSnippet } from '@arclux/glint';

// Astro, Eleventy, Next — anywhere you build the <head>:
`<script>${armSnippet()}</script>`;
```

It sets an attribute that arms a pre-hide rule in `glint.css` — and sets a
timer to remove it again. If glint never loads, if the bundle 404s, if it
throws on a browser you did not test, the attribute comes off by itself and the
page is readable. **That expiry is the entire point.** Do not hand-roll this
without one.

---

## Packaging

ESM only, types shipped, side-effect-free except `init()`.

| Entry                     | Contents                                   |
| ------------------------- | ------------------------------------------ |
| `@arclux/glint`           | `init()`, fade and slide presets           |
| `@arclux/glint/full`      | every preset                               |
| `@arclux/glint/auto`      | auto-init on DOM ready, `window.glint`     |
| `@arclux/glint/element`   | registers `<arc-reveal>`                   |
| `@arclux/glint/easing`    | `EASINGS`, `spring()`                      |
| `@arclux/glint/styles`    | constructable stylesheet for shadow DOM    |
| `@arclux/glint/glint.css` | the CSS tier, print and kill-switch guards |

### No build step

```html
<script type="module" src="/…/@arclux/glint/src/auto.js" data-glint='{"stagger":60}'></script>
```

### `<arc-reveal>`

For pages already written in ARC UI components:

```html
<script type="module">
  import '@arclux/glint/element';
</script>

<arc-reveal preset="fade-from-below" delay="200">
  <arc-card>…</arc-card>
</arc-reveal>
```

It has no shadow root and is not a Lit element — deliberately. No shadow root
means the children are ordinary light DOM, so the server renders the finished
content with no declarative-shadow-DOM pass and no hydration step, and tier 0
holds for free. No Lit means glint keeps its zero-dependency claim.

---

## Testing

```
pnpm test                                # chromium
ENGINES=chromium,webkit,firefox pnpm test  # all three
```

Cross-engine coverage is not optional here: the three engines sit in three
different support tiers for scroll-driven CSS, which is the entire reason the
layering exists.
