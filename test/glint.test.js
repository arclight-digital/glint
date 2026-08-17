import { expect } from '@esm-bundle/chai';

import { init, revealAll, armSnippet } from '../src/index.js';
import { init as initFull } from '../src/full.js';
import {
  mount,
  track,
  cleanup,
  waitFor,
  settled,
  stateOf,
  isRevealed,
  stubMatchMedia,
} from './helpers.js';

/* Spacers above and below the subject. The trailing one matters: without it
   the target is the last thing on the page, and scrollIntoView can only bring
   it as far as the viewport bottom — where the default `-10%` root margin
   excludes it, and nothing ever reveals. */
const TALL = '<div style="height: 300vh"></div>';
const TAIL = '<div style="height: 150vh"></div>';

const opacityOf = (el) => getComputedStyle(el).opacity;
const scrollTo = (el) => el.scrollIntoView({ block: 'center' });

describe('glint / revealing', () => {
  afterEach(cleanup);

  it('reveals an element that is already on screen at load', async () => {
    const host = mount('<div data-reveal="fade">hello</div>');
    const el = host.firstElementChild;
    track(init());

    expect(stateOf(el)).to.equal('pending');
    await settled(el);
    expect(opacityOf(el)).to.equal('1');
  });

  it('holds an off-screen element hidden until it is scrolled to', async () => {
    const host = mount(`${TALL}<div data-reveal="fade">below</div>${TAIL}`);
    const el = host.querySelector('[data-reveal]');
    track(init());

    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');
    expect(isRevealed(el)).to.equal(false);

    scrollTo(el);
    await settled(el);
    expect(opacityOf(el)).to.equal('1');
  });

  it('stamps the element so the CSS tier stands down', () => {
    const host = mount('<div data-reveal="fade"></div>');
    track(init());
    // The stamp identifies *which* instance claimed the element, so the value
    // is an id rather than a constant. The CSS tier only tests for presence,
    // and the `js-` prefix keeps `[data-glint-engine^="js"]` working.
    const engine = host.firstElementChild.getAttribute('data-glint-engine');
    expect(engine).to.be.a('string');
    expect(engine.startsWith('js')).to.equal(true);
  });

  it('leaves no inline styles behind once revealed', async () => {
    const host = mount('<div data-reveal="fade-up"></div>');
    const el = host.firstElementChild;
    track(init());
    await settled(el);
    expect(el.getAttribute('style') ?? '').to.equal('');
  });
});

describe('glint / stagger', () => {
  afterEach(cleanup);

  it('staggers siblings that arrive together', async () => {
    const host = mount(`
      <ul data-reveal-stagger="100">
        <li data-reveal="fade"></li>
        <li data-reveal="fade"></li>
        <li data-reveal="fade"></li>
      </ul>
    `);
    track(init());
    const items = [...host.querySelectorAll('li')];
    await waitFor(() => items.every((el) => el.getAnimations().length), 1000, 'animations');

    const delays = items.map((el) => el.getAnimations()[0].effect.getTiming().delay);
    expect(delays).to.deep.equal([0, 100, 200]);
  });

  it('does not accumulate delay across separate arrivals', async () => {
    const host = mount(`
      <ul data-reveal-stagger="100">
        <li data-reveal="fade" id="a"></li>
        <li style="height: 300vh"></li>
        <li data-reveal="fade" id="b"></li>
        <li style="height: 150vh"></li>
      </ul>
    `);
    track(init());
    const first = host.querySelector('#a');
    const later = host.querySelector('#b');

    await settled(first);
    scrollTo(later);
    await waitFor(() => later.getAnimations().length, 1000, 'second animation');

    // `later` is the third item in the list, but it arrived on its own, so it
    // waits for nothing.
    expect(later.getAnimations()[0].effect.getTiming().delay).to.equal(0);
  });
});

describe('glint / accessibility', () => {
  afterEach(cleanup);

  it('reveals instantly under prefers-reduced-motion, and never hides', () => {
    const restore = stubMatchMedia((q) => q.includes('prefers-reduced-motion'));
    try {
      const host = mount('<div data-reveal="fade-up"></div>');
      const el = host.firstElementChild;
      track(init());
      expect(isRevealed(el)).to.equal(true);
      expect(el.style.opacity).to.equal('');
      expect(opacityOf(el)).to.equal('1');
    } finally {
      restore();
    }
  });

  it('settles everything outstanding when reduced motion is turned on mid-session', async () => {
    const host = mount(`${TALL}<div data-reveal="fade"></div>${TAIL}`);
    const el = host.querySelector('[data-reveal]');
    const controller = track(init());
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    // Same effect as the media query flipping: everything pending settles.
    controller.revealAll();
    expect(isRevealed(el)).to.equal(true);
    expect(opacityOf(el)).to.equal('1');
  });

  it('respects the kill switch on <html>', () => {
    document.documentElement.setAttribute('data-reveal-disabled', '');
    const host = mount('<div data-reveal="fade-up"></div>');
    const el = host.firstElementChild;
    track(init());
    expect(isRevealed(el)).to.equal(true);
    expect(opacityOf(el)).to.equal('1');
  });

  it('reveals a pending element when focus reaches it', async () => {
    const host = mount(`${TALL}<div data-reveal="fade"><button>go</button></div>${TAIL}`);
    const el = host.querySelector('[data-reveal]');
    track(init());
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    el.querySelector('button').focus();
    await waitFor(() => isRevealed(el), 1000, 'focus reveal');
    expect(opacityOf(el)).to.equal('1');
  });
});

describe('glint / failure modes', () => {
  afterEach(cleanup);

  it('reveals an element that can never intersect, inside the timeout', async () => {
    const host = mount('<div style="display:none"><div data-reveal="fade"></div></div>');
    const el = host.querySelector('[data-reveal]');
    track(init({ timeout: 120 }));

    await waitFor(() => isRevealed(el), 1500, 'timeout reveal');
  });

  it('reveals an element clipped away by an overflow ancestor', async () => {
    const host = mount(`
      <div style="height: 40px; overflow: hidden">
        <div style="margin-top: 400px">
          <div data-reveal="fade"></div>
        </div>
      </div>
    `);
    const el = host.querySelector('[data-reveal]');
    track(init({ timeout: 120 }));

    await waitFor(() => isRevealed(el), 1500, 'clipped reveal');
    expect(opacityOf(el)).to.equal('1');
  });

  it('still arms the ceiling for later content under the same clipping ancestor', async () => {
    const host = mount(`
      <div id="clip" style="height: 40px; overflow: hidden">
        <div data-reveal="fade">reachable</div>
      </div>
    `);
    const controller = track(init({ timeout: 120 }));

    // Revealing the first element empties the watch group its clipping
    // ancestor is keyed by — and the ancestor is what the ceiling watches, so
    // whatever arrives under it next depends on that bookkeeping being right.
    await settled(host.querySelector('[data-reveal]'));

    const later = document.createElement('div');
    later.setAttribute('data-reveal', 'fade');
    later.style.marginTop = '400px'; // pushed past the 40px clip: unreachable
    later.textContent = 'unreachable';
    host.querySelector('#clip').append(later);
    controller.refresh();

    await waitFor(() => isRevealed(later), 1500, 'ceiling for the later element');
    expect(opacityOf(later)).to.equal('1');
  });

  it('does not let the timeout fire for content the reader simply has not reached', async () => {
    const host = mount(`${TALL}<div data-reveal="fade"></div>${TAIL}`);
    const el = host.querySelector('[data-reveal]');
    track(init({ timeout: 100 }));

    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(isRevealed(el), 'still waiting to be scrolled to').to.equal(false);

    scrollTo(el);
    await settled(el);
  });

  it('reveals rather than hides when the preset name is unknown', () => {
    const host = mount('<div data-reveal="fade-sideways-through-a-hedge"></div>');
    const el = host.firstElementChild;
    track(init());
    expect(isRevealed(el)).to.equal(true);
    expect(opacityOf(el)).to.equal('1');
  });

  it('lets go of pending elements that a soft navigation removed', async () => {
    const host = mount(`${TALL}<div data-reveal="fade">below</div>${TAIL}`);
    const glint = track(init({ observeMutations: true }));
    const el = host.querySelector('[data-reveal]');
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');
    // Assertions here are on booleans, never on `glint.elements` itself: a
    // failing chai assertion serialises its subject, and pretty-printing an
    // array of DOM nodes is slow enough to hang the runner instead of
    // reporting the regression.
    expect(glint.elements.includes(el), 'pending before the swap').to.equal(true);

    // What a client router does: replace the subtree, tell glint nothing.
    host.innerHTML = `${TALL}<div data-reveal="fade">page two</div>${TAIL}`;

    await waitFor(() => !glint.elements.includes(el), 1000, 'detached element released');
    // Held strongly, it would survive every navigation for the life of the tab.
    expect(
      glint.elements.some((e) => !e.isConnected),
      'nothing detached still pending',
    ).to.equal(false);
    // Released means revealed: a router that re-attaches this node must not
    // find an inline opacity nothing is left to remove.
    expect(el.style.opacity).to.equal('');
    expect(stateOf(el)).to.equal('revealed');
  });

  it('sweeps detached elements on refresh() when mutations are not observed', async () => {
    const host = mount(`${TALL}<div data-reveal="fade">below</div>${TAIL}`);
    const glint = track(init());
    const el = host.querySelector('[data-reveal]');
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    host.innerHTML = `${TALL}<div data-reveal="fade">page two</div>${TAIL}`;
    expect(glint.elements.includes(el), 'nothing has told glint yet').to.equal(true);

    glint.refresh();
    expect(glint.elements.includes(el), 'released by refresh()').to.equal(false);
  });

  it('adopts an element stamped by an engine that no longer exists', async () => {
    // The swap happens on an inner node, not on the mounted host: `mount`
    // remembers the host it returned, and replacing that would leave the
    // replacement — 450vh of spacers — in the document for every later test.
    const host = mount(`<div id="page">${TALL}<div data-reveal="fade">below</div>${TAIL}</div>`);
    const page = host.querySelector('#page');
    const first = init();
    const el = host.querySelector('[data-reveal]');
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    // Exactly what Turbo restores from its cache: a clone captured while the
    // element was pending, carrying the stamp of an engine that is by then
    // gone. Cloning before destroy() is the whole point — destroy() would
    // have cleaned the original.
    const cached = page.cloneNode(true);
    first.destroy();
    page.replaceWith(cached);
    const restored = cached.querySelector('[data-reveal]');
    const deadStamp = restored.getAttribute('data-glint-engine');
    expect(deadStamp, 'stamp survived the clone').to.be.a('string');
    expect(restored.style.opacity, 'hidden state survived the clone').to.equal('0');

    // A fresh engine must claim it rather than step around it. Before this,
    // the dead stamp read as "owned by someone else" and the element was
    // skipped for good — hidden, with nothing left alive to reveal it.
    const second = track(init());
    expect(restored.getAttribute('data-glint-engine'), 'restamped by the live engine').not.to.equal(
      deadStamp,
    );
    expect(second.elements.includes(restored), 'owned and pending again').to.equal(true);

    // Still below the fold, so it waits to be scrolled to like anything else.
    scrollTo(restored);
    await settled(restored);
    expect(opacityOf(restored)).to.equal('1');
  });

  it('leaves a still-running engine its claims when another is destroyed', async () => {
    const host = mount(`${TALL}<div data-reveal="fade" id="a"></div>${TAIL}`);
    const el = host.querySelector('#a');
    const live = track(init());
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');
    const stamp = el.getAttribute('data-glint-engine');

    // A second engine over the same document claims nothing already owned,
    // and tearing it down must not strip the first engine's stamps — the CSS
    // tier would then animate an element the first engine is holding hidden.
    const other = init();
    other.destroy();

    expect(el.getAttribute('data-glint-engine'), 'stamp intact').to.equal(stamp);
    expect(live.elements.includes(el), 'still owned and pending').to.equal(true);
  });

  it('reveals everything on beforeprint', async () => {
    const host = mount(`${TALL}<div data-reveal="fade"></div>${TAIL}`);
    const el = host.querySelector('[data-reveal]');
    track(init());
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    window.dispatchEvent(new Event('beforeprint'));
    expect(isRevealed(el)).to.equal(true);
  });

  it('does not re-hide revealed content on a bfcache restore', async () => {
    const host = mount('<div data-reveal="fade"></div>');
    const el = host.firstElementChild;
    track(init());
    await settled(el);

    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(isRevealed(el)).to.equal(true);
    expect(opacityOf(el)).to.equal('1');
  });

  it('does not re-hide already-revealed content on a second init', async () => {
    const host = mount('<div data-reveal="fade"></div>');
    const el = host.firstElementChild;
    track(init());
    await settled(el);

    track(init());
    expect(isRevealed(el)).to.equal(true);
    expect(opacityOf(el)).to.equal('1');
  });

  it('does not let two instances both claim an element', async () => {
    const host = mount(`${TALL}<div data-reveal="fade"></div>${TAIL}`);
    const el = host.querySelector('[data-reveal]');
    const first = track(init());
    const second = track(init());

    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');
    expect(first.elements).to.include(el);
    expect(second.elements).not.to.include(el);
  });

  it('reveals everything pending when destroyed', async () => {
    const host = mount(`${TALL}<div data-reveal="fade"></div>${TAIL}`);
    const el = host.querySelector('[data-reveal]');
    const controller = init();
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    controller.destroy();
    expect(isRevealed(el)).to.equal(true);
    expect(opacityOf(el)).to.equal('1');
    expect(el.hasAttribute('data-glint-engine')).to.equal(false);
  });

  it('revealAll() is usable on its own as an error boundary', () => {
    const host = mount('<div data-reveal="fade" style="opacity: 0"></div>');
    revealAll(host);
    expect(isRevealed(host.firstElementChild)).to.equal(true);
  });
});

describe('glint / arriving part-way down the page', () => {
  afterEach(cleanup);

  it('shows what is already on screen without animating it', async () => {
    const host = mount(`${TALL}<div data-reveal="fade" id="deep">deep</div>${TAIL}`);
    const el = host.querySelector('#deep');
    scrollTo(el);

    // The engine reads the scroll position when it starts, the same way it
    // would after a hash-link navigation or a restored scroll position.
    track(init());
    await waitFor(() => isRevealed(el), 1000, 'instant reveal');
    expect(el.getAnimations().length, 'no entrance animation').to.equal(0);
    expect(opacityOf(el)).to.equal('1');
  });

  it('does not paint it hidden on the way there', () => {
    const host = mount(`${TALL}<div data-reveal="fade" id="deep">deep</div>${TAIL}`);
    const el = host.querySelector('#deep');
    scrollTo(el);

    track(init());

    // Synchronously, with no `await`: the point is that the element is settled
    // before control ever returns to the browser. Reaching this conclusion from
    // the IntersectionObserver callback instead is a frame late, and a frame is
    // long enough to paint — the reader watches content they were already
    // looking at blink out and back in.
    expect(isRevealed(el), 'settled before the first frame').to.equal(true);
    expect(el.style.opacity, 'never hidden, not even briefly').to.equal('');
    expect(opacityOf(el)).to.equal('1');
  });

  it('still animates content further down the same page', async () => {
    const host = mount(`
      ${TALL}
      <div data-reveal="fade" id="deep"></div>
      <div style="height: 200vh"></div>
      <div data-reveal="fade" id="deeper"></div>
      ${TAIL}
    `);
    scrollTo(host.querySelector('#deep'));
    track(init());

    const deeper = host.querySelector('#deeper');
    await waitFor(() => deeper.style.opacity === '0', 1000, 'hidden state');
    scrollTo(deeper);
    await waitFor(() => deeper.getAnimations().length, 1000, 'animation');
  });
});

/**
 * A custom element that has not upgraded yet is usually being held at
 * `opacity: 0` by its own FOUC guard — `my-thing:not(:defined) { opacity: 0 }`.
 * A WAAPI animation composites above author CSS, so revealing into that fades
 * in unstyled light DOM and then loses it again the moment glint releases and
 * the guard reasserts. Tag names here are unique per test: a definition is
 * permanent and cannot be undone between them.
 */
describe('glint / custom elements that have not upgraded', () => {
  afterEach(cleanup);

  it('waits for the definition before playing an entrance', async () => {
    const tag = 'glint-test-late';
    const host = mount(`${TALL}<${tag} data-reveal="fade">late</${tag}>${TAIL}`);
    const el = host.querySelector(tag);
    track(init());
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    scrollTo(el);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(el.getAnimations().length, 'no entrance while undefined').to.equal(0);
    expect(isRevealed(el), 'still waiting for the definition').to.equal(false);

    customElements.define(tag, class extends HTMLElement {});
    await settled(el);
    expect(opacityOf(el)).to.equal('1');
  });

  it('releases one that never upgrades rather than holding it hostage', async () => {
    const tag = 'glint-test-ghost';
    const host = mount(`${TALL}<${tag} data-reveal="fade">ghost</${tag}>${TAIL}`);
    const el = host.querySelector(tag);
    track(init({ timeout: 120 }));
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    // Waiting on `whenDefined` is not a promise to reveal — it never settles
    // for a tag nobody registers — so the ceiling has to still be the backstop.
    scrollTo(el);
    await waitFor(() => isRevealed(el), 1500, 'ceiling release');
    // Released with nothing left on it, so the page's own rules are the only
    // thing deciding, exactly as if glint had never been loaded.
    expect(el.getAttribute('style') ?? '', 'no inline residue').to.equal('');
    expect(opacityOf(el)).to.equal('1');
  });

  it('does not defer on a plain element wrapping un-upgraded children', async () => {
    const host = mount(
      `${TALL}<div data-reveal="fade"><glint-test-child>x</glint-test-child></div>${TAIL}`,
    );
    const el = host.querySelector('[data-reveal]');
    track(init());
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    // The wrapper's own resting opacity is 1, so it is safe to animate. Waiting
    // on a descendant would stall a page's reveals on one slow definition.
    scrollTo(el);
    await settled(el);
    expect(opacityOf(el)).to.equal('1');
  });
});

describe('glint / dynamic content', () => {
  afterEach(cleanup);

  it('claims content added later, on refresh()', async () => {
    const host = mount('<div id="slot"></div>');
    const controller = track(init());

    const added = document.createElement('div');
    added.setAttribute('data-reveal', 'fade');
    host.querySelector('#slot').append(added);
    expect(stateOf(added)).to.equal(null);

    controller.refresh();
    await settled(added);
  });

  it('claims content added later, with observeMutations', async () => {
    const host = mount('<div id="slot"></div>');
    track(init({ observeMutations: true }));

    const added = document.createElement('div');
    added.setAttribute('data-reveal', 'fade');
    host.querySelector('#slot').append(added);

    await settled(added, 2000);
  });
});

describe('glint / entries', () => {
  afterEach(cleanup);

  it('the full entry resolves presets the core entry does not', async () => {
    const host = mount('<div data-reveal="zoom-in"></div>');
    const el = host.firstElementChild;
    track(initFull());
    expect(el.style.transform).to.equal('scale(0.92)');
    await settled(el);
  });

  it('armSnippet produces something with its own expiry', () => {
    const snippet = armSnippet(1234);
    expect(snippet).to.contain('data-glint-arm');
    expect(snippet).to.contain('setTimeout');
    expect(snippet).to.contain('1234');
  });

  it('init clears the pre-hide arm once it owns the elements', () => {
    document.documentElement.setAttribute('data-glint-arm', '');
    mount('<div data-reveal="fade"></div>');
    track(init());
    expect(document.documentElement.hasAttribute('data-glint-arm')).to.equal(false);
  });
});
