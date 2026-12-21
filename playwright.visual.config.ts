import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';
import { VISUAL_NOW } from './e2e/visual/now';

/**
 * Visual regression: compares every screen with the committed baselines in
 * `e2e/visual/__screenshots__`, on a production build and the standalone mock API.
 * How to run, review and update them: `docs/visual-regression.md`.
 *
 * Text renders differently on every system, so this runs only in the Playwright
 * image that CI uses. Its version must equal `@playwright/test`'s.
 */
if (!existsSync('/ms-playwright')) {
  throw new Error(
    'Visual tests run only in the pinned Playwright image. See docs/visual-regression.md.',
  );
}

const APP_PORT = 3330;
const MOCK_API_PORT = 8798;
const MOCK_API_URL = `http://localhost:${MOCK_API_PORT}`;

/** Exact sizes, at one device pixel per CSS pixel. */
const touch = { ...devices['Desktop Chrome'], isMobile: true, hasTouch: true };
const desktop = devices['Desktop Chrome'];
const VIEWPORTS = {
  phone: { ...touch, viewport: { width: 390, height: 844 } },
  'tablet-portrait': { ...touch, viewport: { width: 768, height: 1024 } },
  'tablet-landscape': { ...touch, viewport: { width: 1024, height: 768 } },
  desktop: { ...desktop, viewport: { width: 1440, height: 900 } },
  'desktop-large': { ...desktop, viewport: { width: 1920, height: 1080 } },
};

export default defineConfig({
  testDir: './e2e/visual',
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  // A missing baseline fails; only an explicit `--update-snapshots` writes one.
  updateSnapshots: 'none',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // No retries: a screenshot that differs only sometimes is a defect to fix.
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  expect: {
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      // Stricter than Playwright's 0.2, which misses a small change of a colour token.
      threshold: 0.02,
      maxDiffPixels: 0,
    },
  },
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    channel: 'chromium',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
  },
  projects: Object.entries(VIEWPORTS).map(([name, use]) => ({ name, use })),
  // Started by `node`, not pnpm, as in `playwright.config.ts`.
  webServer: [
    {
      command: 'node node_modules/tsx/dist/cli.mjs src/test/mock-api/server.ts',
      port: MOCK_API_PORT,
      env: {
        MOCK_API_PORT: String(MOCK_API_PORT),
        NODE_OPTIONS: '--import ./e2e/visual/frozen-clock.mjs',
        VISUAL_NOW,
      },
      reuseExistingServer: false,
    },
    {
      command: `pnpm build && node node_modules/next/dist/bin/next start --port ${APP_PORT}`,
      port: APP_PORT,
      env: {
        NEXT_PUBLIC_API_BASE_URL: MOCK_API_URL,
      },
      timeout: 300_000,
      reuseExistingServer: false,
    },
  ],
});
