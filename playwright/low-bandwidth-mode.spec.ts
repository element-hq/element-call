/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Browser, expect, type Page, test } from "@playwright/test";

import { SpaHelpers } from "./spa-helpers.ts";
import {
  expectInboundVideo,
  expectNoInboundVideo,
  expectSpotlightLayout,
  inboundVideoWidths,
  openVideoSettings,
  recordPeerConnections,
  setLowBandwidthMode,
} from "./utils/low-bandwidth-mode.ts";

test.describe("Low bandwidth mode", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "Reads inbound video from Chromium's statistics, and shares a fake screen",
  );
  test.slow();

  test("has no switch in the lobby's settings", async ({ page }) => {
    await page.goto("/");
    await SpaHelpers.createCall(page, "Alice", "Low bandwidth");

    await openVideoSettings(page);

    await expect(
      page.getByText("Blur the background of the video", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("checkbox", { name: "Low bandwidth mode" }),
    ).toHaveCount(0);
  });

  test("receives no cameras, and receives them again when turned off", async ({
    browser,
  }) => {
    const { alice, bob } = await twoInACall(browser);
    await expectInboundVideo(alice);

    await setLowBandwidthMode(alice, true);

    // Bob's camera looks off to Alice, and nothing of it arrives
    await expect(tileOf(alice, "Bob")).toHaveAttribute(
      "data-video-enabled",
      "false",
    );
    await expectNoInboundVideo(alice);

    // Bob's screen share is shown to Alice as usual, at its lowest layer
    await bob.getByRole("switch", { name: "Share screen" }).click();
    await expectSpotlightLayout(alice);
    await expect(
      alice.locator('video[data-source="screenShare"]'),
    ).toBeVisible();
    await expectInboundVideo(alice);
    const widths = await inboundVideoWidths(alice);
    test.info().annotations.push({
      type: "screen share width received in the mode",
      description: widths.join(", "),
    });
    expect(widths.length).toBeGreaterThan(0);
    for (const width of widths) expect(width).toBeLessThanOrEqual(960);
    await bob.getByRole("switch", { name: "Sharing screen" }).click();

    await setLowBandwidthMode(alice, false);
    const firstFrameMs = await expectInboundVideo(alice);
    test.info().annotations.push({
      type: "video back after turning the mode off",
      description: `${firstFrameMs} ms`,
    });
    await expect(tileOf(alice, "Bob")).toHaveAttribute(
      "data-video-enabled",
      "true",
    );
  });

  test("stays on through a reconnection, and can be turned off during one", async ({
    browser,
  }) => {
    const { alice } = await twoInACall(browser);
    await setLowBandwidthMode(alice, true);
    await expectNoInboundVideo(alice);

    await alice.context().setOffline(true);
    await expect(
      alice.getByRole("dialog", { name: "Reconnecting…" }),
    ).toBeVisible({ timeout: 30000 });
    await alice.context().setOffline(false);
    await expect(
      alice.getByRole("dialog", { name: "Reconnecting…" }),
    ).not.toBeVisible({ timeout: 30000 });
    await expectNoInboundVideo(alice);

    // The switch is reachable over the reconnecting backdrop
    await alice.context().setOffline(true);
    await expect(
      alice.getByRole("dialog", { name: "Reconnecting…" }),
    ).toBeVisible({ timeout: 30000 });
    await setLowBandwidthMode(alice, false);
    await alice.context().setOffline(false);
    await expectInboundVideo(alice);
  });
});

async function twoInACall(
  browser: Browser,
): Promise<{ alice: Page; bob: Page }> {
  const aliceContext = await browser.newContext({ reducedMotion: "reduce" });
  await recordPeerConnections(aliceContext);
  const alice = await aliceContext.newPage();
  await alice.goto("/");
  await SpaHelpers.createCall(alice, "Alice", "Low bandwidth", true);
  const inviteLink = await SpaHelpers.getCallInviteLink(alice);

  const bob = await (await browser.newContext()).newPage();
  await SpaHelpers.joinCallFromInviteLink(bob, inviteLink, "Bob");
  await SpaHelpers.expectVideoTilesCount(alice, 2);
  return { alice, bob };
}

function tileOf(page: Page, name: string): ReturnType<Page["getByTestId"]> {
  return page
    .getByTestId("videoTile")
    .filter({ has: page.getByTestId("name_tag").filter({ hasText: name }) })
    .first();
}
