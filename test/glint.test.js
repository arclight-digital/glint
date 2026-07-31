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
    expect(host.firstElementChild.getAttribute('data-glint-engine')).to.equal('js');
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
