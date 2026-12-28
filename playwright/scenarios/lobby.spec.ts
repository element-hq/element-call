/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test } from "@playwright/test";

import { AN_EMPTY_CALL, ScenarioHelpers } from "./scenario-helpers.ts";

test("BugFix: When unmuting in lobby, you had to click twice to unmute in call", async ({
  page,
}) => {
  await ScenarioHelpers.open(page, AN_EMPTY_CALL, { lobby: true });

  const microphoneButton = page.getByTestId("incall_mute");
  const cameraButton = page.getByTestId("incall_videomute");
  // Wait for devices to enumerate before the button enables.
  await expect(microphoneButton).toBeEnabled({ timeout: 10_000 });
  await microphoneButton.click();
  await cameraButton.click();

  // Should be muted now
  await expect(microphoneButton).toHaveAccessibleName("Unmute microphone");
  await expect(cameraButton).toHaveAccessibleName("Start video");

  await page.getByTestId("lobby_joinCall").click();
  await expect(page.getByTestId("incall_leave")).toBeVisible();
  await expect(page.getByTestId("videoTile")).toHaveCount(1);

  // Click again on the mute button. it should unmute
  await microphoneButton.click();
  await expect(microphoneButton).toHaveAccessibleName("Mute microphone");

  await cameraButton.click();
  await expect(cameraButton).toHaveAccessibleName("Stop video");
});
