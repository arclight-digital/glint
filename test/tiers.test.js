import { expect } from '@esm-bundle/chai';

import { init, supportsCssTier } from '../src/index.js';
import { mount, track, cleanup, waitFor, settled, isRevealed } from './helpers.js';

const TALL = '<div style="height: 300vh"></div>';
const TAIL = '<div style="height: 150vh"></div>';
const scrollTo = (el) => el.scrollIntoView({ block: 'center' });
const opacityOf = (el) => getComputedStyle(el).opacity;

describe('glint / tier handover', () => {
  afterEach(cleanup);

  it('leaves scrub elements to the stylesheet where the engine supports it', () => {
    const host = mount('<div data-reveal="fade" data-reveal-mode="scrub"></div>');
    const el = host.firstElementChild;
    const controller = track(init());

    if (supportsCssTier()) {
      // Unclaimed and untouched: no engine stamp, no inline hiding, nothing
      // for the JS tier to undo. The CSS rules apply precisely because the
      // element carries no `data-glint-engine`.
      expect(el.hasAttribute('data-glint-engine')).to.equal(false);
      expect(el.getAttribute('style') ?? '').to.equal('');
      expect(controller.elements).not.to.include(el);
    } else {
      // No scroll-driven CSS to hand off to, so it degrades to a plain
      // reveal rather than to nothing at all.
      expect(el.hasAttribute('data-glint-engine'), 'claimed by the JS tier').to.equal(true);
    }
  });

  it('claims scrub elements anyway when the JS tier is forced', () => {
    const host = mount('<div data-reveal="fade" data-reveal-mode="scrub"></div>');
    const el = host.firstElementChild;
    track(init({ engine: 'js' }));
    expect(el.hasAttribute('data-glint-engine'), 'claimed by the JS tier').to.equal(true);
  });

  it('falls back to the JS tier when engine:css has nothing to fall back on', () => {
    const host = mount('<div data-reveal="fade"></div>');
    const el = host.firstElementChild;
    track(init({ engine: 'css' }));

    expect(el.hasAttribute('data-glint-engine')).to.equal(supportsCssTier() ? false : true);
  });

  it('claims and settles scrub and engine:css elements when disabled: true', () => {
    const host = mount('<div data-reveal="fade" data-reveal-mode="scrub"></div>');
    const el = host.firstElementChild;
    track(init({ disabled: true, engine: 'css' }));

    expect(el.hasAttribute('data-glint-engine')).to.equal(true);
    expect(isRevealed(el)).to.equal(true);
    expect(opacityOf(el)).to.equal('1');
  });

  it('hands elements back on destroy, still marked revealed', async () => {
    const host = mount(`${TALL}<div data-reveal="fade"></div>${TAIL}`);
    const el = host.querySelector('[data-reveal]');
    const controller = init();
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    controller.destroy();
    expect(el.hasAttribute('data-glint-engine')).to.equal(false);
    // The state attribute has to stay: it is what stops the CSS tier from
    // adopting an element that is already on screen and animating it again.
    expect(el.getAttribute('data-glint-state')).to.equal('revealed');
    expect(opacityOf(el)).to.equal('1');
  });
});

describe('glint / repeat mode', () => {
  afterEach(cleanup);

  it('re-hides on exit and reveals again on re-entry', async () => {
    const host = mount(`
      <div style="height: 120vh"></div>
      <div data-reveal="fade" data-reveal-mode="repeat"></div>
      ${TAIL}
    `);
    const el = host.querySelector('[data-reveal]');
    track(init());

    scrollTo(el);
    await settled(el);

    window.scrollTo(0, 0);
    await waitFor(() => !isRevealed(el), 2000, 're-hide');
    expect(el.style.opacity).to.equal('0');

    scrollTo(el);
    await settled(el);
    expect(opacityOf(el)).to.equal('1');
  });

  it('re-hidden elements are pending again, so revealAll still reaches them', async () => {
    const host = mount(`
      <div style="height: 120vh"></div>
      <div data-reveal="fade" data-reveal-mode="repeat"></div>
      ${TAIL}
    `);
    const el = host.querySelector('[data-reveal]');
    const controller = track(init());

    scrollTo(el);
    await settled(el);
    window.scrollTo(0, 0);
    await waitFor(() => !isRevealed(el), 2000, 're-hide');

    controller.revealAll();
    expect(isRevealed(el)).to.equal(true);
    expect(opacityOf(el)).to.equal('1');
  });

  it('still re-hides an on-screen repeat element after landing mid-page', async () => {
    const host = mount(`
      <div style="height: 150vh"></div>
      <div data-reveal="fade" data-reveal-mode="repeat">deep repeat</div>
      ${TAIL}
    `);
    const el = host.querySelector('[data-reveal]');
    scrollTo(el);
    track(init());

    expect(isRevealed(el)).to.equal(true);
    window.scrollTo(0, 0);
    await waitFor(() => !isRevealed(el), 2000, 're-hide after deep landing');
    expect(el.style.opacity).to.equal('0');
  });
});

describe('glint / the kill switch is live', () => {
  afterEach(cleanup);

  it('settles pending elements the moment it is set, with no stylesheet loaded', async () => {
    const host = mount(`${TALL}<div data-reveal="fade"></div>${TAIL}`);
    const el = host.querySelector('[data-reveal]');
    track(init());
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    document.documentElement.setAttribute('data-reveal-disabled', '');
    await waitFor(() => isRevealed(el), 1000, 'kill switch reveal');
    expect(opacityOf(el)).to.equal('1');
  });
});

describe('glint / bookkeeping', () => {
  afterEach(cleanup);

  it('stops tracking an element once it is revealed', async () => {
    const host = mount('<div data-reveal="fade"></div>');
    const el = host.firstElementChild;
    const controller = track(init());

    expect(controller.elements).to.include(el);
    await settled(el);
    // Revealed elements are released. Holding them would pin every element
    // the page has ever shown for as long as the page lives.
    expect(controller.elements).not.to.include(el);
  });

  it('claims a large batch without a per-element layout read/write cycle', async () => {
    const items = Array.from(
      { length: 150 },
      () => '<div data-reveal="fade-up" style="height: 4vh"></div>',
    ).join('');
    const host = mount(items);
    const controller = track(init());

    // Not a timing assertion — just that every element in a large batch is
    // accounted for, since the two-pass claim reorders when writes happen.
    const all = [...host.querySelectorAll('[data-reveal]')];
    expect(all.every((el) => el.hasAttribute('data-glint-engine'))).to.equal(true);
    const claimed = controller.elements;
    expect(claimed.length + all.filter((el) => isRevealed(el)).length).to.equal(150);
  });
});
