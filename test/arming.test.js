import { expect } from '@esm-bundle/chai';

import { init, arm, armSnippet } from '../src/index.js';
import { mount, track, cleanup, waitFor, stubMatchMedia } from './helpers.js';

const ARM = 'data-glint-arm';
const armed = () => document.documentElement.hasAttribute(ARM);
const opacityOf = (el) => getComputedStyle(el).opacity;

/**
 * `arm()` is the soft-navigation half of the first-frame story. `armSnippet()`
 * runs once, on a full page load; a client router never re-runs it, so without
 * this the entry page is flash-free and every page after it is not.
 *
 * These tests link the shipped stylesheet, because the claim is about what the
 * reader sees rather than about an attribute: arming that does not actually
 * hide anything would pass an attribute assertion and fail the reader.
 */
describe('glint / arming a soft navigation', () => {
  let link;

  before(async () => {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/src/glint.css';
    const loaded = new Promise((resolve, reject) => {
      link.addEventListener('load', resolve, { once: true });
      link.addEventListener('error', () => reject(new Error('glint.css failed to load')), {
        once: true,
      });
    });
    document.head.append(link);
    await loaded;
  });

  after(() => link.remove());

  afterEach(cleanup);

  it('hides content parsed after the swap, before anything has claimed it', () => {
    // The router is about to replace the page: arm, then insert.
    arm();
    const host = mount('<div data-reveal="fade-up">page two</div>');
    const el = host.firstElementChild;

    // No engine has touched this element — no stamp, no inline style. The
    // stylesheet alone is holding it back, which is the whole trick.
    expect(el.hasAttribute('data-glint-engine'), 'unclaimed').to.equal(false);
    expect(el.getAttribute('style') ?? '', 'no inline hidden state').to.equal('');
    expect(opacityOf(el), 'hidden by the armed rule').to.equal('0');
  });

  it('disarms once the JS tier has taken the hidden state over', () => {
    arm();
    mount('<div data-reveal="fade-up"></div>');
    expect(armed()).to.equal(true);

    track(init());
    expect(armed(), 'init() disarmed').to.equal(false);
  });

  it('disarms from an engine that was already running before the swap', () => {
    // The htmx shape: one long-lived engine, no teardown, content swapped
    // underneath it. `start()` already ran, so the disarm has to come from
    // `refresh()` or it never comes at all.
    const controller = track(init());
    arm();
    mount('<div data-reveal="fade-up"></div>');
    expect(armed()).to.equal(true);

    controller.refresh();
    expect(armed(), 'refresh() disarmed').to.equal(false);
  });

  it('releases the pre-hide on its own when glint never comes back', async () => {
    // The load-bearing property. A navigation that is abandoned, or an engine
    // that is destroyed and never restarted, must not leave the page blank.
    arm(60);
    const host = mount('<div data-reveal="fade-up">stranded</div>');
    expect(opacityOf(host.firstElementChild)).to.equal('0');

    await waitFor(() => !armed(), 1000, 'pre-hide expiry');
    expect(opacityOf(host.firstElementChild), 'readable without glint').to.equal('1');
  });

  it('re-arming replaces the expiry rather than stacking another one', async () => {
    arm(50);
    arm(600);
    // If the first timer were still pending it would disarm at ~50ms and the
    // new content would flash while the router was still swapping.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(armed(), 'still armed under the second timer').to.equal(true);
  });

  it('does not arm under reduced motion', () => {
    const restore = stubMatchMedia((q) => q.includes('prefers-reduced-motion'));
    try {
      arm();
      expect(armed(), 'nothing to hide the first frame of').to.equal(false);
    } finally {
      restore();
    }
  });

  it('falls back to 3000ms for non-finite or negative timeouts', () => {
    expect(armSnippet(Infinity)).to.contain('3000');
    expect(armSnippet(-100)).to.contain('3000');
  });

  it('replaces an earlier armSnippet() expiry when re-armed at runtime', async () => {
    new Function(armSnippet(50))();
    arm(600);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(armed(), 'armSnippet timer did not strip arm() early').to.equal(true);
  });
});
