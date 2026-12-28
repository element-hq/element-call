/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test, type Page } from "@playwright/test";

import { AN_EMPTY_CALL, ScenarioHelpers } from "./scenario-helpers.ts";

// The bug from issue #4403. Without a lobby the call decides what to publish
// once, as its view mounts. A camera the browser listed a moment later
// switched its button to "on" without anything being published: the other
// side kept waiting for media.
//
// The bug depends on timing (camera listed before or after the call opens),
// so this forces the bad timing every run.
test("Publishes a camera the browser lists only once the call is on screen", async ({
  page,
}) => {
  await listDevicesOnlyInTheCall(page);
  // Straight into the call, as a call without a lobby
  await ScenarioHelpers.open(page, AN_EMPTY_CALL);

  await expect(
    page.getByRole("switch", { name: "Stop video", checked: true }),
  ).toBeVisible();

  // What the SFU has of me: a camera, and not a muted one
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          window
            .scenario!.backend.mediaBackend.snapshot()
            .local.tracks?.find(({ source }) => source === "camera")?.muted,
      ),
    )
    .toBe(false);
  await ScenarioHelpers.expectVideoTilesCount(page, 1);
});

/**
 * Holds the device list back until the call view shows a tile, as a browser
 * that is slow to answer does. Call before the page loads.
 */
async function listDevicesOnlyInTheCall(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    const enumerate = devices.enumerateDevices.bind(devices);
    const inTheCall = new Promise<void>((resolve) => {
      const poll = setInterval(() => {
        if (document.querySelector("[data-testid='videoTile']") === null)
          return;
        clearInterval(poll);
        setTimeout(resolve, 500);
      }, 50);
    });
    devices.enumerateDevices = async (): Promise<MediaDeviceInfo[]> => {
      await inTheCall;
      return enumerate();
    };
  });
}
