/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test } from "@playwright/test";

import { ScenarioHelpers } from "./scenario-helpers.ts";

test("can only interact with header and footer while reconnecting", async ({
  page,
}) => {
  await ScenarioHelpers.open(page, "the-connection-drops");
  await ScenarioHelpers.expectVideoTilesCount(page, 3);

  // Five seconds without the media connection
  await ScenarioHelpers.start(page, "media-drops");
  const reconnecting = page.getByRole("dialog", { name: "Reconnecting…" });
  await expect(reconnecting).toBeVisible();
  // The toast takes the tiles out of the accessibility tree
  await expect(
    page
      .getByTestId("videoTile")
      .getByRole("img", { name: "Reconnecting…", includeHidden: true })
      .first(),
  ).toBeVisible();

  // Tab order should jump directly from header to footer, skipping media tiles
  await page.getByRole("switch", { name: "Mute microphone" }).focus();
  await expect(
    page.getByRole("switch", { name: "Mute microphone" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Microphone" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("switch", { name: "Stop video" })).toBeFocused();
  // Still reconnecting: what was checked above was checked in that state
  await expect(reconnecting).toBeVisible();
  // Most critically, we should be able to press the hangup button
  await page.getByRole("button", { name: "End call" }).click();
});
