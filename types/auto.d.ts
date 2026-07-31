/**
 * Importing this module initialises glint with defaults once the DOM is ready
 * and assigns the controller to `window.glint`.
 */
import type { GlintController } from './index.js';

declare global {
  interface Window {
    glint?: GlintController;
  }
}

export {};
