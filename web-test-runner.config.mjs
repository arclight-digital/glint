import { playwrightLauncher } from '@web/test-runner-playwright';

/* The three engines sit in three different support tiers for scroll-driven
   CSS, which is the whole reason glint is layered. `ENGINES=chromium,webkit`
   runs more of them; the default stays chromium so the common case is fast. */
const products = (process.env.ENGINES ?? 'chromium').split(',');

export default {
  files: ['test/**/*.test.js'],
  nodeResolve: true,
  browsers: products.map((product) => playwrightLauncher({ product })),

  /* Reveals are made of real scrolling and real animations, so a single test
     legitimately spends a second or more waiting. Mocha's 2s default leaves no
     headroom once three browsers are competing for one machine — which showed
     up as three engine-specific "failures" that were only ever contention. */
  testFramework: {
    config: { timeout: '10000' },
  },
};
