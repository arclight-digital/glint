/** Shared fixtures for the glint tests. */

const created = new Set();
const engines = new Set();

/** Mount HTML and remember it for cleanup. */
export function mount(html) {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.append(host);
  created.add(host);
  return host;
}

/** Track a controller so cleanup can destroy it. */
export function track(controller) {
  engines.add(controller);
  return controller;
}

export function cleanup() {
  for (const controller of engines) controller.destroy();
  engines.clear();
  for (const host of created) host.remove();
  created.clear();
  document.documentElement.removeAttribute('data-reveal-disabled');
  document.documentElement.removeAttribute('data-glint-arm');
  window.scrollTo(0, 0);
}

/** Poll until `check` is truthy, or fail after `timeout` ms. */
export async function waitFor(check, timeout = 2000, label = 'condition') {
  const deadline = performance.now() + timeout;
  for (;;) {
    const value = check();
    if (value) return value;
    if (performance.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

export const stateOf = (el) => el.getAttribute('data-glint-state');
export const isRevealed = (el) => stateOf(el) === 'revealed';

/** Wait for an element to settle, including the animation. */
export async function settled(el, timeout = 3000) {
  await waitFor(() => isRevealed(el), timeout, 'reveal');
  await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {})));
  return el;
}

/** Replace window.matchMedia for the duration of a test. */
export function stubMatchMedia(matcher) {
  const original = window.matchMedia;
  const listeners = new Map();
  window.matchMedia = (query) => {
    const mql = {
      media: query,
      matches: matcher(query),
      addEventListener: (_type, fn) => listeners.set(fn, query),
      removeEventListener: (_type, fn) => listeners.delete(fn),
      addListener: () => {},
      removeListener: () => {},
    };
    return mql;
  };
  return () => {
    window.matchMedia = original;
    listeners.clear();
  };
}
