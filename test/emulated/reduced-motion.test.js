import { expect } from '@esm-bundle/chai';

import { init, armSnippet } from '../../src/index.js';
import { mount, track, cleanup, isRevealed } from '../helpers.js';

const opacityOf = (el) => getComputedStyle(el).opacity;

/**
 * Run under a browser context that genuinely reports
 * `prefers-reduced-motion: reduce` — not a stubbed `matchMedia`.
 *
 * The distinction matters. A stub proves the reduced-motion branch behaves; it
 * cannot prove glint asks the question, asks it of the right media query, or
 * that the shipped stylesheet guards its own hidden states. Each of those has
 * failed silently in other libraries while their unit tests stayed green.
 */
describe('glint / reduced motion, emulated', () => {
  before(() => {
    // If this fails the whole file is meaningless, so assert the premise
    // rather than let every test below pass for the wrong reason.
    expect(
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      'browser context must report reduced motion',
    ).to.equal(true);
  });

  afterEach(cleanup);

  it('reveals immediately, and never applies a hidden state', () => {
    const host = mount(`
      <div data-reveal="fade">a</div>
      <div data-reveal="fade-up">b</div>
      <div data-reveal="fade-from-left">c</div>
    `);
    track(init());

    for (const el of host.querySelectorAll('[data-reveal]')) {
      const name = el.getAttribute('data-reveal');
      expect(isRevealed(el), name).to.equal(true);
      expect(el.style.opacity, `${name} inline opacity`).to.equal('');
      expect(el.style.transform, `${name} inline transform`).to.equal('');
      expect(opacityOf(el), `${name} computed opacity`).to.equal('1');
    }
  });

  it('creates no animation at all', () => {
    const host = mount('<div data-reveal="fade-up">a</div>');
    const el = host.firstElementChild;
    track(init());

    // Reduced motion means reveal instantly, not animate quickly.
    expect(el.getAnimations().length).to.equal(0);
    expect(document.getAnimations().filter((a) => a.effect?.target === el).length).to.equal(0);
  });

  it('still reveals off-screen content rather than stranding it', () => {
    const host = mount('<div style="height: 300vh"></div><div data-reveal="fade">below</div>');
    const el = host.lastElementChild;
    track(init());

    // Nothing here waits on an IntersectionObserver: under reduced motion the
    // element is settled at claim time, wherever it happens to be.
    expect(isRevealed(el)).to.equal(true);
    expect(opacityOf(el)).to.equal('1');
  });

  it('still claims elements, so the CSS tier does not animate them either', () => {
    const host = mount('<div data-reveal="fade-up">a</div>');
    const el = host.firstElementChild;
    track(init());

    expect(el.hasAttribute('data-glint-engine'), 'claimed by the JS tier').to.equal(true);
  });

  it('armSnippet declines to arm the pre-hide', () => {
    const host = mount('<div data-reveal="fade">a</div>');
    const el = host.firstElementChild;

    // The snippet is the one thing that hides content before glint loads, so
    // it checks the query itself rather than trusting the stylesheet.
    new Function(armSnippet(5000))();

    expect(document.documentElement.hasAttribute('data-glint-arm')).to.equal(false);
    expect(opacityOf(el)).to.equal('1');
  });
});

describe('glint / reduced motion, stylesheet only', () => {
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

  it('runs no scroll-driven animation with the stylesheet alone', () => {
    const host = mount('<div data-reveal="fade-up">a</div>');
    const el = host.firstElementChild;

    // The CSS tier lives inside `@media not (prefers-reduced-motion: reduce)`.
    // Without this test that guard could be deleted and every JS-tier test in
    // the repo would still pass.
    expect(el.getAnimations().length).to.equal(0);
    expect(opacityOf(el)).to.equal('1');
  });

  it('does not hide even when the pre-hide is armed', () => {
    const host = mount('<div data-reveal="fade">a</div>');
    const el = host.firstElementChild;

    // Belt and braces: armSnippet refuses to set this under reduced motion,
    // but if anything else did, the rule itself is still guarded.
    document.documentElement.setAttribute('data-glint-arm', '');
    expect(opacityOf(el)).to.equal('1');
  });
});
