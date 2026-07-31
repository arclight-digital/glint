import { expect } from '@esm-bundle/chai';

import { init } from '../src/index.js';
import { mount, track, cleanup, waitFor, settled, isRevealed } from './helpers.js';

const opacityOf = (el) => getComputedStyle(el).opacity;

/**
 * The three rows of the failure-mode table that are about glint *not running*.
 *
 * These are the load-bearing claims — the whole reason the revealed state is
 * the default — and they are the easiest ones to leave as an argument rather
 * than a test, because nothing visibly breaks when they regress. A stylesheet
 * that grew an unconditional `opacity: 0` would pass every other test in this
 * repo and fail all three of these.
 */
describe('glint / when the script never runs', () => {
  let link;

  before(async () => {
    // The shipped file itself, linked the way a consumer links it. Asserting
    // against a hand-built copy of the rules would defeat the point: the
    // thing that must not grow a hidden state is glint.css.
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

  it('leaves every element visible when init() is never called', () => {
    const host = mount(`
      <div data-reveal="fade">a</div>
      <div data-reveal="fade-up">b</div>
      <div data-reveal="fade-from-left">c</div>
    `);

    for (const el of host.querySelectorAll('[data-reveal]')) {
      expect(opacityOf(el), el.getAttribute('data-reveal')).to.equal('1');
      expect(el.hasAttribute('data-glint-state')).to.equal(false);
    }
  });

  it('reveals everything when init() throws', () => {
    const host = mount('<div data-reveal="fade-up">a</div>');
    const el = host.firstElementChild;

    // An invalid selector makes querySelectorAll throw inside the engine — a
    // genuine failure during init, not a simulated one. It has to be properly
    // malformed: `[data-reveal` does not throw, because browsers forgive the
    // unclosed bracket and parse it as `[data-reveal]`.
    const controller = init({ selector: '::' });

    expect(isRevealed(el)).to.equal(true);
    expect(opacityOf(el)).to.equal('1');

    // The returned controller is inert rather than absent, so a consumer
    // calling refresh() later does not get a second, different error.
    expect(() => {
      controller.refresh();
      controller.revealAll();
      controller.destroy();
    }).not.to.throw();
  });

  it('never blanks content when the script arrives late', async () => {
    const host = mount('<div data-reveal="fade-up">a</div>');
    const el = host.firstElementChild;

    // Whatever a slow network does to the bundle, the content is readable in
    // the meantime — there is no window in which this element is hidden.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(opacityOf(el)).to.equal('1');

    track(init());
    await settled(el);
    expect(opacityOf(el)).to.equal('1');
  });

  it('releases the armed pre-hide by itself if glint never initialises', async () => {
    // armSnippet() is the one place a hidden state exists before JS runs, so
    // it is the one place that could strand a page. The expiry is the whole
    // reason it is safe; this is the test that it actually fires.
    const host = mount('<div data-reveal="fade">a</div>');
    const el = host.firstElementChild;

    document.documentElement.setAttribute('data-glint-arm', '');
    setTimeout(() => document.documentElement.removeAttribute('data-glint-arm'), 100);

    expect(opacityOf(el), 'armed, so hidden').to.equal('0');
    await waitFor(() => opacityOf(el) === '1', 2000, 'pre-hide to release itself');
  });
});
