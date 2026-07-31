import { playwrightLauncher } from '@web/test-runner-playwright';

/**
 * The reduced-motion run.
 *
 * Separate from the main config because it needs the browser itself to report
 * `prefers-reduced-motion: reduce`, which is a property of the browser context
 * and therefore of the whole run. The rest of the suite has to see the default,
 * so the two cannot share one config.
 *
 * This exists because stubbing `matchMedia` — which the main suite does — proves
 * the branch runs but not that glint ever asks the real question. For a library
 * whose central accessibility claim is this one, that gap is the wrong one to
 * leave.
 */
const products = (process.env.ENGINES ?? 'chromium').split(',');

export default {
  files: ['test/emulated/**/*.test.js'],
  nodeResolve: true,
  browsers: products.map((product) =>
    playwrightLauncher({
      product,
      createBrowserContext: ({ browser }) => browser.newContext({ reducedMotion: 'reduce' }),
    }),
  ),
  testFramework: {
    config: { timeout: '10000' },
  },
};
