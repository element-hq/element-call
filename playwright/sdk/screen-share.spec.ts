/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, type Page, test } from "@playwright/test";

import { receivedWidth, startPair, tileOf, type User } from "./harness.ts";

/**
 * A member who stops receiving video still sees the other members' screen
 * shares, but only at the lowest layer the sharer sends, however large the
 * share is shown.
 */

test.describe.configure({ mode: "serial", timeout: 300_000 });
test.skip(
  ({ browserName }) => browserName === "firefox",
  "LiveKit publishes a screen share from Firefox without simulcast, so there is no low layer to receive",
);

/** The width of the low layer a screen share is published with. */
const LOW_LAYER_WIDTH = 960;

let pages: [Page, Page];
let users: [User, User];

test.beforeAll(async ({ browser }) => {
  ({ pages, users } = await startPair(browser, "sdkshare"));
  for (const page of pages)
    await expect(page.getByTestId("member")).toHaveCount(2, {
      timeout: 60_000,
    });
});

test.afterAll(async () => {
  for (const page of pages ?? []) await page.context().close();
});

test("a screen share is received at its lowest layer while video is off", async () => {
  const [sharer, viewer] = pages;
  await sharer.getByRole("button", { name: "Share screen" }).click();
  const tile = tileOf(viewer, users[0]);
  const share = tile.locator('video[data-source="screenShare"]');
  // Wide enough that adaptive stream alone would ask for the top layer. Adaptive
  // stream stops a video out of view, so the page is tall enough to show the
  // share below the camera without scrolling, whichever cameras come and go.
  await viewer.setViewportSize({ width: 1400, height: 2400 });
  await tile.evaluate((t) => (t.style.width = "1280px"));
  // Above the low layer, or the test below proves nothing
  await receivedWidth(share, (width) => width > LOW_LAYER_WIDTH);

  await viewer.getByRole("button", { name: "Receive video" }).click();
  await receivedWidth(share, (width) => width > 0 && width <= LOW_LAYER_WIDTH);
  // Still playing, not a last frame left behind
  const before = Number(await share.getAttribute("data-frames"));
  await expect
    .poll(async () => Number(await share.getAttribute("data-frames")))
    .toBeGreaterThan(before);

  await viewer.getByRole("button", { name: "Receive video" }).click();
  await receivedWidth(share, (width) => width > LOW_LAYER_WIDTH);
});
