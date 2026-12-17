import { expect } from '@esm-bundle/chai';

import { init } from '../src/index.js';
import '../src/element.js';
import { mount, track, cleanup, waitFor, settled, isRevealed } from './helpers.js';

const opacityOf = (el) => getComputedStyle(el).opacity;

/**
 * `<arc-reveal>` is a thin spelling of the data-attribute API, so these tests
 * are mostly about the translation being faithful — and about the element not
 * quietly acquiring the properties it was designed to avoid (a shadow root, a
 * framework dependency, a layout of its own).
 *
 * The element shares one engine across the page, created on first connect, so
 * there is no controller to destroy between tests. That is deliberate: a
 * consumer sprinkling these through a page should not get one observer set per
 * element.
 */
describe('glint / <arc-reveal>', () => {
  afterEach(cleanup);

  it('is defined and upgrades', () => {
    expect(customElements.get('arc-reveal')).to.be.a('function');
    const host = mount('<arc-reveal>a</arc-reveal>');
    expect(host.firstElementChild).to.be.instanceOf(customElements.get('arc-reveal'));
  });

  it('has no shadow root, so children stay light DOM', () => {
    const host = mount('<arc-reveal><span id="child">a</span></arc-reveal>');
    const el = host.firstElementChild;

    // This is what makes SSR free: the server renders the children as-is,
    // with no declarative-shadow-DOM pass and nothing to hydrate.
    expect(el.shadowRoot).to.equal(null);
    expect(el.querySelector('#child')).to.exist;
  });

  it('lays out as a block without a stylesheet from the consumer', () => {
    const host = mount('<arc-reveal>a</arc-reveal>');
    expect(getComputedStyle(host.firstElementChild).display).to.equal('block');
  });

  it('defaults to fade-from-below when no preset is given', () => {
    const host = mount('<arc-reveal>a</arc-reveal>');
    expect(host.firstElementChild.getAttribute('data-reveal')).to.equal('fade-from-below');
  });

  it('translates its attributes into the data-attribute API', () => {
    const host = mount(`
      <arc-reveal
        preset="zoom-in"
        delay="120"
        duration="300"
        easing="linear"
        distance="40px"
        threshold="all"
        stagger="50"
        timeout="900"
        mode="repeat"
      >a</arc-reveal>
    `);
    const el = host.firstElementChild;

    expect(el.getAttribute('data-reveal')).to.equal('zoom-in');
    expect(el.getAttribute('data-reveal-delay')).to.equal('120');
    expect(el.getAttribute('data-reveal-duration')).to.equal('300');
    expect(el.getAttribute('data-reveal-easing')).to.equal('linear');
    expect(el.getAttribute('data-reveal-distance')).to.equal('40px');
    expect(el.getAttribute('data-reveal-threshold')).to.equal('all');
    expect(el.getAttribute('data-reveal-stagger')).to.equal('50');
    expect(el.getAttribute('data-reveal-timeout')).to.equal('900');
    expect(el.getAttribute('data-reveal-mode')).to.equal('repeat');
  });

  it('resolves a full-set preset, not just the core ones', async () => {
    const host = mount('<arc-reveal preset="blur-in">a</arc-reveal>');
    const el = host.firstElementChild;
    await waitFor(() => isRevealed(el) || el.style.filter !== '', 1000, 'claim');
    await settled(el);
    expect(opacityOf(el)).to.equal('1');
  });

  it('reveals on its own, with no init() call from the consumer', async () => {
    const host = mount('<arc-reveal preset="fade">a</arc-reveal>');
    await settled(host.firstElementChild);
    expect(opacityOf(host.firstElementChild)).to.equal('1');
  });

  it('exposes reveal() for content that must appear early', async () => {
    const host = mount('<div style="height: 300vh"></div><arc-reveal preset="fade">a</arc-reveal>');
    const el = host.lastElementChild;
    await waitFor(() => el.style.opacity === '0', 1000, 'hidden state');

    el.reveal();
    expect(isRevealed(el)).to.equal(true);
    expect(opacityOf(el)).to.equal('1');
  });

  it('picks up an attribute changed after connection', () => {
    const host = mount('<arc-reveal preset="fade">a</arc-reveal>');
    const el = host.firstElementChild;

    el.setAttribute('delay', '250');
    expect(el.getAttribute('data-reveal-delay')).to.equal('250');

    el.removeAttribute('delay');
    expect(el.hasAttribute('data-reveal-delay')).to.equal(false);
  });

  it('does not hijack plain [data-reveal] elements on the page', () => {
    const host = mount(`
      <div data-reveal="fade" id="plain">plain</div>
      <arc-reveal preset="fade">wrapped</arc-reveal>
    `);
    const plain = host.querySelector('#plain');
    expect(plain.hasAttribute('data-glint-engine'), 'plain element unclaimed').to.equal(false);

    track(init({ duration: 180 }));
    expect(plain.hasAttribute('data-glint-engine'), 'claimed by consumer init()').to.equal(true);
  });

  it('preserves explicit data-reveal-* attributes written on <arc-reveal>', () => {
    const host = mount('<arc-reveal data-reveal-delay="220">a</arc-reveal>');
    expect(host.firstElementChild.getAttribute('data-reveal-delay')).to.equal('220');
  });

  it('lays out as a block inside a shadow root', () => {
    const host = mount('<div></div>').firstElementChild;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<arc-reveal preset="fade">inside shadow</arc-reveal>';
    const el = shadow.querySelector('arc-reveal');
    expect(getComputedStyle(el).display).to.equal('block');
  });
});
