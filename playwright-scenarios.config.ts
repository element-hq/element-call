/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { defineConfig, devices } from "@playwright/test";

import { SCENARIOS_URL } from "./playwright/scenarios/scenario-helpers.ts";

// The specs that play a call view on the interactive scenarios' mocked
// backend. A config of their own, so that they start no homeserver, no SFU
// and none of the other suite's web servers.
export default defineConfig({
  testDir: "./playwright/scenarios",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI
    ? [["list"], ["github"], ["blob"]]
    : [["list"], ["html"]],
  use: {
    baseURL: SCENARIOS_URL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "scenarios",
      use: {
        ...devices["Desktop Chrome"],
        // Disabling motion-based animations helps Playwright position the
        // cursor correctly when clicking on menus etc.
        reducedMotion: "reduce",
        permissions: ["microphone", "camera"],
        launchOptions: {
          args: [
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            "--mute-audio",
          ],
        },
      },
    },
  ],
  webServer: {
    // The build loads a seventh faster per test than the dev server's modules
    command: process.env.CI ? "pnpm scenarios:start" : "pnpm scenarios",
    url: SCENARIOS_URL,
    reuseExistingServer: !process.env.CI,
    gracefulShutdown: { signal: "SIGTERM", timeout: 500 },
  },
});
