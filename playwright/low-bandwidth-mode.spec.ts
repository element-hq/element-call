/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Browser, expect, type Page, test } from "@playwright/test";

import { SpaHelpers } from "./spa-helpers.ts";
import {
  cancelButton,
  expectInboundVideo,
  expectNoInboundVideo,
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
      page.getByRole("checkbox", { name: "Blur the background of the video" }),
    ).toBeVisible();
    await expect(
      page.getByRole("checkbox", { name: "Low bandwidth mode" }),
    ).toHaveCount(0);
  });

  test("receives no cameras and sends no video, and Cancel gives the camera back", async ({
    browser,
  }) => {
    const { alice, bob } = await twoInACall(browser);
    await expectInboundVideo(alice);
    await expect(cancelButton(alice)).toHaveCount(0);

    await setLowBandwidthMode(alice, true);
    await expect(cancelButton(alice)).toBeVisible();

    // Bob's camera looks off to Alice, and nothing of it arrives
    await expect(tileOf(alice, "Bob")).toHaveAttribute(
      "data-video-enabled",
      "false",
    );
    await expectNoInboundVideo(alice);
    // Alice's camera is off, for her and for Bob
    await expect(
      alice.getByRole("switch", { name: "Start video" }),
    ).toHaveAttribute("aria-disabled", "true");
    await expect(tileOf(bob, "Alice")).toHaveAttribute(
      "data-video-enabled",
      "false",
    );

    // Bob's screen share is shown to Alice as usual, at its lowest layer
    await bob.getByRole("switch", { name: "Share screen" }).click();
    await expect(alice.getByRole("radio", { name: "Spotlight" })).toBeChecked();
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
    await bob.getByRole("switch", { name: "Share screen" }).click();

    // From the keyboard, to check where focus lands once the indicator goes
    await cancelButton(alice).focus();
    await alice.keyboard.press("Enter");
    await expect(cancelButton(alice)).toHaveCount(0);
    await expect(alice.getByTestId("incall_videomute")).toBeFocused();
    const firstFrameMs = await expectInboundVideo(alice);
    test.info().annotations.push({
      type: "video back after turning the mode off",
      description: `${firstFrameMs} ms`,
    });
    await expect(
      alice.getByRole("switch", { name: "Stop video" }),
    ).toBeVisible();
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
