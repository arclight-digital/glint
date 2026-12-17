import { expect } from '@esm-bundle/chai';

import { init, supportsCssTier } from '../src/index.js';
import { glintStyles, glintCssText } from '../src/styles.js';
import { mount, track, cleanup, waitFor, settled, isRevealed } from './helpers.js';

const opacityOf = (el) => getComputedStyle(el).opacity;

function shadowHost(html) {
  const host = mount('<div></div>').firstElementChild;
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = html;
  return { host, shadow };
}

describe('glint / shadow DOM', () => {
  afterEach(cleanup);

  it('does not reach into shadow roots on its own', () => {
    const { shadow } = shadowHost('<div data-reveal="fade">a</div>');
    track(init());

    // querySelectorAll does not cross shadow boundaries, and glint does not
    // pretend otherwise. Silently walking every shadow root on the page would
    // be a surprising amount of work to do by default.
    expect(shadow.querySelector('[data-reveal]').hasAttribute('data-glint-engine')).to.equal(false);
  });

  it('claims shadow content when the root is passed to refresh()', async () => {
    const { shadow } = shadowHost('<div data-reveal="fade">a</div>');
    const el = shadow.querySelector('[data-reveal]');
    const controller = track(init());

    controller.refresh(shadow);
    expect(el.hasAttribute('data-glint-engine'), 'claimed by the JS tier').to.equal(true);
    await settled(el);
    expect(opacityOf(el)).to.equal('1');
  });

  it('reveals shadow content when focus reaches it', async () => {
    const { shadow } = shadowHost(
      '<div style="height: 300vh"></div><div data-reveal="fade"><button>go</button></div>',
    );
    const el = shadow.querySelectorAll('[data-reveal]')[0];
    const controller = track(init());
    controller.refresh(shadow);
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    // The focusin listener sits on the document, where the event has been
    // retargeted to the host — so finding the real element means walking the
    // composed path, not calling closest() on the target.
    shadow.querySelector('button').focus();
    await waitFor(() => isRevealed(el), 1000, 'focus reveal');
    expect(opacityOf(el)).to.equal('1');
  });

  it('offers an adoptable stylesheet that hides nothing by itself', () => {
    const { shadow } = shadowHost('<div data-reveal="fade-up">a</div>');
    const el = shadow.querySelector('[data-reveal]');

    expect(glintStyles, 'constructable stylesheets are supported here').to.be.instanceOf(
      CSSStyleSheet,
    );
    shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, glintStyles];

    // Same guarantee as the document stylesheet: adopting it must never be
    // what makes content disappear.
    expect(opacityOf(el)).to.equal('1');
  });

  it('runs the CSS tier inside a shadow root where the engine supports it', async () => {
    const { shadow } = shadowHost(
      '<div data-reveal="fade-up">a</div><div style="height: 300vh"></div>',
    );
    const el = shadow.querySelector('[data-reveal]');
    shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, glintStyles];

    if (!supportsCssTier()) {
      // Nothing to hand off to: the element is simply visible, which is the
      // whole point of tier 0.
      expect(el.getAnimations().length).to.equal(0);
      expect(opacityOf(el)).to.equal('1');
      return;
    }

    // No JS tier involved at all — this is the browser reading the stylesheet
    // and driving the reveal off a view timeline.
    await waitFor(() => el.getAnimations().length > 0, 1000, 'scroll-driven animation');
    const [animation] = el.getAnimations();
    expect(animation.timeline, 'bound to a scroll timeline, not the clock').not.to.equal(
      document.timeline,
    );
  });

  it('ships the shadow rules as text for anyone without constructable sheets', () => {
    expect(glintCssText).to.contain(':host');
    expect(glintCssText).to.contain('animation-timeline: view()');
    // `:root` never matches inside a shadow root, so it must not appear.
    expect(glintCssText).not.to.contain(':root');
  });

  it('does not clobber --reveal-* tokens inherited from the host', () => {
    const { host, shadow } = shadowHost('<div data-reveal="fade-up">a</div>');
    host.style.setProperty('--reveal-distance', '64px');
    shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, glintStyles];

    const el = shadow.querySelector('[data-reveal]');
    expect(getComputedStyle(el).getPropertyValue('--reveal-distance').trim()).to.equal('64px');
  });

  it('strips data-glint-engine from shadow elements on destroy()', async () => {
    const { shadow } = shadowHost('<div data-reveal="fade">a</div>');
    const el = shadow.querySelector('[data-reveal]');
    const controller = init();

    controller.refresh(shadow);
    expect(el.hasAttribute('data-glint-engine')).to.equal(true);

    controller.destroy();
    expect(el.hasAttribute('data-glint-engine')).to.equal(false);
    expect(isRevealed(el)).to.equal(true);
  });

  it('reveals shadow content clipped by a light-DOM overflow:hidden ancestor', async () => {
    const outer = mount('<div style="height: 40px; overflow: hidden"><div></div></div>');
    const hostEl = outer.firstElementChild.firstElementChild;
    const shadow = hostEl.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<div style="margin-top: 400px"><div data-reveal="fade">clipped</div></div>';
    const el = shadow.querySelector('[data-reveal]');
    const controller = track(init({ timeout: 120 }));

    controller.refresh(shadow);
    await waitFor(() => isRevealed(el), 1500, 'shadow clipped reveal');
    expect(opacityOf(el)).to.equal('1');
  });
});

describe('glint / a custom scroll root', () => {
  afterEach(cleanup);

  const SCROLLER = `
    <div id="scroller" style="height: 200px; overflow: auto">
      <div style="height: 800px"></div>
      <div data-reveal="fade" id="target">a</div>
      <div style="height: 800px"></div>
    </div>
  `;

  it('holds content hidden until the container scrolls, not the page', async () => {
    const host = mount(SCROLLER);
    const scroller = host.querySelector('#scroller');
    const el = host.querySelector('#target');
    track(init({ root: '#scroller' }));

    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');
    expect(isRevealed(el)).to.equal(false);

    scroller.scrollTop = 700;
    await settled(el);
    expect(opacityOf(el)).to.equal('1');
  });

  it('accepts the container as an element as well as a selector', async () => {
    const host = mount(SCROLLER);
    const scroller = host.querySelector('#scroller');
    const el = host.querySelector('#target');
    track(init({ root: scroller }));

    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');
    scroller.scrollTop = 700;
    await settled(el);
    expect(opacityOf(el)).to.equal('1');
  });

  it('still reveals if the container never scrolls', async () => {
    const host = mount(SCROLLER);
    const el = host.querySelector('#target');
    track(init({ root: '#scroller', timeout: 150 }));

    // The forced-reveal ceiling has to work against a custom root too — an
    // element the reader never scrolls to inside a panel is exactly the case
    // that strands content elsewhere.
    await waitFor(() => isRevealed(el), 2000, 'timeout reveal');
    expect(opacityOf(el)).to.equal('1');
  });
});
