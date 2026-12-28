/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test } from "@playwright/test";

import { SpaHelpers } from "../spa-helpers.ts";
import {
  cancelButton,
  setLowBandwidthMode,
} from "../utils/low-bandwidth-mode.ts";

test("@mobile a tap on the camera button in Low bandwidth mode says why it stays off", async ({
  page,
}) => {
  await page.goto("/");
  await SpaHelpers.createCall(page, "John Doe", "Low bandwidth", true);
  await expect(page.getByTestId("name_tag")).toContainText("John Doe");

  await setLowBandwidthMode(page, true);
  // Before forcing an interaction with the camera button, tap the microphone
  // button to make sure that the overflow menu has fully dismissed
  await page.getByTestId("incall_mute").click();
  const camera = page.getByTestId("incall_videomute");
  await expect(camera).toHaveAttribute("aria-disabled", "true");
  // Playwright treats aria-disabled as disabled and would wait for it to clear
  await camera.tap({ force: true });

  await expect(page.getByRole("tooltip")).toHaveText(
    "You can't turn on your camera while low bandwidth mode is on. To turn it off, select Cancel.",
  );
  await expect(camera).toHaveAttribute("aria-checked", "false");

  await cancelButton(page).tap();
  await expect(camera).not.toHaveAttribute("aria-disabled", "true");
});
