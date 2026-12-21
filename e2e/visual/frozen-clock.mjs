/*
 * Preloaded into the mock API by `playwright.visual.config.ts` (`node --import`):
 * "now" is always `VISUAL_NOW`. Timers still run; explicit dates are unaffected.
 */
const now = Date.parse(process.env.VISUAL_NOW ?? '');
if (Number.isNaN(now)) throw new Error('frozen-clock.mjs needs a valid VISUAL_NOW.');

const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length === 0 ? [now] : args));
  }
  static now() {
    return now;
  }
};
