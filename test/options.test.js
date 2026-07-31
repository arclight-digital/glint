import { expect } from '@esm-bundle/chai';

import {
  DEFAULTS,
  parseTime,
  parseThreshold,
  resolveOptions,
  staggerGroupOf,
} from '../src/options.js';
import { corePresets, coreAliases, makeResolver, resolveCorePreset } from '../src/presets.js';
import { resolveFullPreset } from '../src/presets-full.js';
import { spring, resolveEasing, EASINGS } from '../src/easing.js';
import { mount, cleanup } from './helpers.js';

describe('glint / option parsing', () => {
  afterEach(cleanup);

  it('reads bare numbers as milliseconds', () => {
    expect(parseTime('200')).to.equal(200);
    expect(parseTime(200)).to.equal(200);
  });

  it('reads CSS time units', () => {
    expect(parseTime('200ms')).to.equal(200);
    expect(parseTime('0.4s')).to.equal(400);
  });

  it('returns undefined for junk, so the layer below still wins', () => {
    expect(parseTime('soon')).to.equal(undefined);
    expect(parseTime('')).to.equal(undefined);
    expect(parseTime(null)).to.equal(undefined);
    expect(parseThreshold('most')).to.equal(undefined);
  });

  it('accepts the threshold words', () => {
    expect(parseThreshold('some')).to.equal(0);
    expect(parseThreshold('all')).to.equal(1);
    expect(parseThreshold(0.5)).to.equal(0.5);
  });

  it('clamps thresholds into range', () => {
    expect(parseThreshold(4)).to.equal(1);
    expect(parseThreshold(-1)).to.equal(0);
  });
});

describe('glint / option precedence', () => {
  afterEach(cleanup);

  it('falls back to the defaults', () => {
    const host = mount('<div data-reveal="fade"></div>');
    const options = resolveOptions(host.firstElementChild, {});
    expect(options.duration).to.equal(DEFAULTS.duration);
    expect(options.preset).to.equal('fade');
  });

  it('lets a custom property beat the defaults', () => {
    const host = mount('<div data-reveal="fade" style="--reveal-duration: 900ms"></div>');
    const options = resolveOptions(host.firstElementChild, {});
    expect(options.duration).to.equal(900);
  });

  it('lets init() options beat a custom property', () => {
    const host = mount('<div data-reveal="fade" style="--reveal-duration: 900ms"></div>');
    const options = resolveOptions(host.firstElementChild, { duration: 250 });
    expect(options.duration).to.equal(250);
  });

  it('lets a data attribute beat init() options', () => {
    const host = mount(
      '<div data-reveal="fade" data-reveal-duration="120" style="--reveal-duration: 900ms"></div>',
    );
    const options = resolveOptions(host.firstElementChild, { duration: 250 });
    expect(options.duration).to.equal(120);
  });

  it('inherits stagger from the group that declares it', () => {
    const host = mount('<ul data-reveal-stagger="60"><li data-reveal="fade"></li></ul>');
    const item = host.querySelector('li');
    expect(resolveOptions(item, {}).stagger).to.equal(60);
    expect(staggerGroupOf(item)).to.equal(host.querySelector('ul'));
  });

  it('lets an item override its group stagger', () => {
    const host = mount(
      '<ul data-reveal-stagger="60"><li data-reveal="fade" data-reveal-stagger="10"></li></ul>',
    );
    expect(resolveOptions(host.querySelector('li'), {}).stagger).to.equal(10);
  });

  it('resolves easing names but passes CSS values through', () => {
    expect(resolveEasing('out')).to.equal(EASINGS.out);
    expect(resolveEasing('linear(0, 0.4, 1)')).to.equal('linear(0, 0.4, 1)');
    expect(resolveEasing('')).to.equal(EASINGS.out);
  });
});

describe('glint / presets', () => {
  afterEach(cleanup);

  const ctx = { distance: '24px', dir: 'ltr' };

  it('names presets for where the element comes from', () => {
    expect(corePresets['fade-from-left'](ctx).transform).to.contain('-24px');
    expect(corePresets['fade-from-right'](ctx).transform).to.contain('24px');
    expect(corePresets['fade-from-right'](ctx).transform).not.to.contain('-24px');
  });

  it('starts below for fade-from-below, so the element rises', () => {
    expect(corePresets['fade-from-below'](ctx).transform).to.equal('translate3d(0, 24px, 0)');
  });

  it('maps the short aliases onto the explicit names', () => {
    expect(resolveCorePreset('fade-up')).to.equal(corePresets['fade-from-below']);
    expect(resolveCorePreset('fade-left')).to.equal(corePresets['fade-from-left']);
  });

  it('mirrors the logical presets under RTL', () => {
    const ltr = corePresets['fade-from-start']({ ...ctx, dir: 'ltr' });
    const rtl = corePresets['fade-from-start']({ ...ctx, dir: 'rtl' });
    expect(ltr.transform).to.contain('-24px');
    expect(rtl.transform).to.contain('24px');
    expect(rtl.transform).not.to.contain('-24px');
  });

  it('negates a distance without assuming pixels', () => {
    const rem = corePresets['fade-from-above']({ distance: '2rem', dir: 'ltr' });
    expect(rem.transform).to.equal('translate3d(0, -2rem, 0)');
  });

  it('keeps the core presets out of the core bundle only when unused', () => {
    expect(resolveCorePreset('zoom-in')).to.equal(undefined);
    expect(resolveFullPreset('zoom-in')).to.be.a('function');
    expect(resolveFullPreset('fade-up')).to.be.a('function');
  });

  it('warns once per unknown name, and points a core-bundle miss at /full', () => {
    // A fresh resolver, not the module-level one: the dedupe is per resolver,
    // so sharing it would make this test depend on what ran before it.
    const resolve = makeResolver(corePresets, coreAliases, ' import from /full.');
    const original = console.warn;
    const warnings = [];
    console.warn = (...args) => warnings.push(args.join(' '));
    try {
      resolve('zoom-in');
      resolve('zoom-in');
      resolve('fade-up');
    } finally {
      console.warn = original;
    }

    expect(warnings.length, 'once per name, not once per element').to.equal(1);
    expect(warnings[0]).to.contain('zoom-in');
    expect(warnings[0]).to.contain('/full');
  });
});

describe('glint / spring sampling', () => {
  it('produces a CSS linear() easing that starts at 0 and ends at 1', () => {
    const { easing, duration } = spring();
    expect(easing).to.match(/^linear\(0, /);
    expect(easing).to.match(/1\)$/);
    expect(duration).to.be.greaterThan(0);
  });

  it('overshoots when underdamped, and does not when overdamped', () => {
    const values = (s) =>
      s.easing
        .slice('linear('.length, -1)
        .split(',')
        .map((n) => Number.parseFloat(n));

    expect(Math.max(...values(spring({ stiffness: 200, damping: 10 })))).to.be.greaterThan(1);
    expect(Math.max(...values(spring({ stiffness: 200, damping: 60 })))).to.equal(1);
  });

  it('settles fastest at critical damping, in both directions', () => {
    // 2·√(stiffness·mass) is the critical value. Below it the spring wastes
    // time oscillating; above it the slow exponential drags the tail out. A
    // sampler that reported monotonically shorter durations for more damping
    // would be describing something other than a spring.
    const bouncy = spring({ stiffness: 180, damping: 12 });
    const critical = spring({ stiffness: 180, damping: 2 * Math.sqrt(180) });
    const sluggish = spring({ stiffness: 180, damping: 60 });

    expect(critical.duration).to.be.lessThan(bouncy.duration);
    expect(critical.duration).to.be.lessThan(sluggish.duration);
  });
});
