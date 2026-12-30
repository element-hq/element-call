/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test } from "@playwright/test";

import { SpaHelpers } from "./spa-helpers.ts";

// What the call view does with a shared screen is in
// scenarios/screen-share.spec.ts. This is the part a scenario cannot tell:
// that the screen travels through the SFU.
test("A shared screen reaches the other participant", async ({
  browser,
  page,
  browserName,
}) => {
  test.skip(
    browserName === "firefox",
    "The is test is not working on firefox CI environment. No mic/audio device inputs so cam/mic are disabled",
  );
  // Two browsers and a real call.
  test.slow();

  await page.goto("/");
  await SpaHelpers.createCall(page, "Sharer", "Screen share", true);
  const inviteLink = await SpaHelpers.getCallInviteLink(page);
  await page.keyboard.press("Escape");

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await SpaHelpers.joinCallFromInviteLink(guest, inviteLink, "Watcher");
  await SpaHelpers.expectVideoTilesCount(guest, 2);

  await page.getByRole("switch", { name: "Share screen" }).click();

  const screen = guest.locator('video[data-source="screenShare"]');
  await expect(screen).toHaveCount(1, { timeout: 10_000 });
  // Not only the tile: frames of it have arrived
  await expect
    .poll(
      async () =>
        screen.evaluate((video: HTMLVideoElement) => video.videoWidth),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(0);

  await guestContext.close();
});
