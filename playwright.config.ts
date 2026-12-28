/*
Copyright 2025 New Vector Ltd.
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { join } from "path";

import { COMPONENT_HARNESS_URL } from "./playwright/component/harness.ts";
import { SDK_HARNESS_URL } from "./playwright/sdk/harness.ts";
import { WIDGET_RTC_SDK_URL } from "./playwright/widget/test-helpers.ts";

const baseURL = process.env.USE_DOCKER
  ? "http://localhost:8080"
  : "https://localhost:3000";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Needed by the synapse admin API called in fixtures
process.env.NODE_EXTRA_CA_CERTS = join(
  __dirname,
  "backend/dev_tls_local-ca.crt",
);

const commonDeviceOptions = {
  // Disabling motion-based animations helps Playwright position the cursor
  // correctly when clicking on menus etc.
  reducedMotion: "reduce" as const,
  ignoreHTTPSErrors: true,
};

const desktopChrome = {
  ...devices["Desktop Chrome"],
  ...commonDeviceOptions,
  permissions: ["clipboard-write", "clipboard-read", "microphone", "camera"],
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--mute-audio",
    ],
  },
};

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: "./playwright",
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,
  /**
   * Reporter to use. See https://playwright.dev/docs/test-reporters
   *
   * On CI, `list` prints a line per test as it finishes, which keeps the job
   * log moving; `github` annotates failures on the PR; the `blob` format is
   * uploaded by sharded CI runs and combined into a HTML report by the workflow.
   */
  reporter: process.env.CI
    ? [["list"], ["github"], ["blob"]]
    : [["list"], ["html"]],
  /* Stop a broken run early on CI instead of waiting out every retry. */
  maxFailures: process.env.CI ? 5 : undefined,
  /* Under the job's 60 minute limit, so a hung run still ends with a report. */
  globalTimeout: process.env.CI ? 50 * 60 * 1000 : undefined,
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('/')`. */
    baseURL,

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: "on-first-retry",
  },
  /* Configure projects for major browsers */
  projects: [
    {
      // Builds the embedded package into the directory the other site's
      // Element Web container serves it from (see docker-compose-playwright.yml).
      name: "build-embedded",
      testMatch: "**/widget/embedded/build.setup.ts",
    },
    {
      // Builds the widget RTC SDK's example widget for its preview server
      name: "build-widget-rtc-sdk",
      testMatch: "**/widget/widget-rtc-sdk.setup.ts",
    },
    {
      name: "chromium",
      // scenarios/ has a config of its own: playwright-scenarios.config.ts
      testIgnore: ["**/mobile/**", "**/widget/**", "**/scenarios/**"],
      use: desktopChrome,
    },
    {
      // Element Call as a widget in Element Web, on Chromium. This uses its
      // own project so that it can be sharded on CI.
      name: "widget",
      dependencies: ["build-embedded"],
      testMatch: "**/widget/**/*.@(spec|test).ts",
      testIgnore: "**/widget/widget-rtc-sdk.spec.ts",
      use: desktopChrome,
    },
    {
      // The widget RTC SDK's example widget in Element Web. CI does not run
      // this project; see widget-rtc-sdk/README.md for running it by hand.
      name: "widget-rtc-sdk",
      dependencies: ["build-widget-rtc-sdk"],
      testMatch: "**/widget/widget-rtc-sdk.spec.ts",
      use: desktopChrome,
    },
    {
      name: "firefox",
      dependencies: ["build-embedded"],
      testIgnore: [
        "**/mobile/**",
        "**/widget/widget-rtc-sdk.spec.ts",
        "**/scenarios/**",
      ],
      use: {
        ...devices["Desktop Firefox"],
        ...commonDeviceOptions,
        launchOptions: {
          firefoxUserPrefs: {
            "permissions.default.microphone": 1,
            "permissions.default.camera": 1,
            // Equivalent to Chromium's --use-fake-device-for-media-stream:
            // feeds a synthetic media stream so getUserMedia and
            // enumerateDevices work on CI runners without real hardware.
            "media.navigator.streams.fake": true,
            "media.navigator.permission.disabled": true,
            // Vite serves HTTPS over HTTP/2, and Firefox intermittently stalls
            // on Node's HTTP/2 server with a page that never finishes loading
            // (one run in five or so, locally). Every server in the suite
            // still speaks HTTP/1.1, so nothing is lost by insisting on it.
            "network.http.http2.enabled": false,
          },
        },
      },
    },
    {
      name: "mobile",
      testMatch: "**/mobile/**",
      use: {
        ...devices["Pixel 7"],
        ...commonDeviceOptions,
        permissions: [
          "clipboard-write",
          "clipboard-read",
          "microphone",
          "camera",
        ],
        launchOptions: {
          args: [
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            "--mute-audio",
          ],
        },
      },
    },

    // No safari for now, until I find a solution to fix `Not allowed to request resource` due to calling
    // clear http to the homeserver
  ],

  /* Run your local dev server before starting the tests */
  webServer: [
    {
      command: "./scripts/playwright-webserver-command.sh",
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      ignoreHTTPSErrors: true,
      gracefulShutdown: {
        signal: "SIGTERM",
        timeout: 500,
      },
    },
    {
      // The harness that embeds Element Call as a component. Always a Vite dev
      // server, whether or not the app itself is being served from Docker,
      // since there is nothing to build: it is a development page only.
      command: "pnpm dev:component",
      url: COMPONENT_HARNESS_URL,
      reuseExistingServer: !process.env.CI,
      ignoreHTTPSErrors: true,
      gracefulShutdown: {
        signal: "SIGTERM",
        timeout: 500,
      },
    },
    {
      // The harness that uses the MatrixRTC SDK without Element Call. A Vite
      // dev server for the same reason as the component's.
      command: "pnpm dev:sdk",
      url: SDK_HARNESS_URL,
      reuseExistingServer: !process.env.CI,
      ignoreHTTPSErrors: true,
      gracefulShutdown: {
        signal: "SIGTERM",
        timeout: 500,
      },
    },
    {
      // The widget RTC SDK's example widget, which Element Web opens as a
      // widget. Bundled rather than from the dev server: Firefox now and then
      // stalls on the dev server's hundreds of module requests. Servers start
      // before any project, so the build-widget-rtc-sdk project fills the
      // directory later and only the projects that open the widget wait for
      // it. Until then there is no page, hence the port rather than the url.
      command:
        "mkdir -p dist-widget-rtc-sdk-example && " +
        "pnpm exec vite preview --config vite-widget-rtc-sdk-dev.config.ts",
      port: Number(new URL(WIDGET_RTC_SDK_URL).port),
      reuseExistingServer: !process.env.CI,
      ignoreHTTPSErrors: true,
      gracefulShutdown: {
        signal: "SIGTERM",
        timeout: 500,
      },
    },
  ],
});
