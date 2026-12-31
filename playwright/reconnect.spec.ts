/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test } from "@playwright/test";

import { SpaHelpers } from "./spa-helpers";

test("shows what is interrupted while reconnecting, and the call stays usable", async ({
  page,
}) => {
  await page.goto("/");

  // The reconnecting state is entered via the probablyLeft timer, which
  // mirrors the delayed leave event's timeout. With delegation that timeout
  // is one hour, putting it out of reach of the clock fast-forward below.
  // Keep the leave client-managed so its short timeout applies.
  await SpaHelpers.disableLeaveDelegation(page);
  await page.getByTestId("home_callName").click();
  await page.getByTestId("home_callName").fill("Test call");
  await page.getByTestId("home_displayName").click();
  await page.getByTestId("home_displayName").fill("Test user");
  // If we do not call fastForward here, we end up with Date.now() returning an actual timestamp
  // but once we call `await page.clock.fastForward(20000);` later this will reset Date.now() to 0
  // and we will never get into probablyDisconnected state?
  await page.clock.fastForward(10);
  await page.getByTestId("home_go").click();

  await expect(page.locator("video")).toBeVisible();
  await expect(page.getByTestId("lobby_joinCall")).toBeVisible();

  // Join the call
  await page.getByTestId("lobby_joinCall").click();

  // The media tile for the local user should become visible
  await new Promise((resolve) => setTimeout(resolve, 1500));
  await expect(page.getByTestId("name_tag")).toContainText("Test user");

  // Now disconnect from the internet
  await page.route("https://synapse.m.localhost/**/*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 10000));
    await route.continue();
  });
  await page.clock.fastForward(20000);

  // The footer says what is interrupted
  const interruptions = page.getByRole("button", {
    name: "Service interruptions More info",
  });
  await expect(interruptions).toBeVisible();
  await interruptions.click();
  const panel = page.getByRole("dialog", { name: "Service interruptions" });
  await expect(panel).toContainText("Encryption keys");
  await expect(panel).toContainText("Emoji reactions");
  await expect(panel).toContainText("Your audio and video");
  await page.keyboard.press("Escape");
  await expect(panel).not.toBeVisible();

  // The tiles stay in the accessibility tree, each saying it is reconnecting
  await expect(
    page.getByTestId("videoTile").getByRole("img", { name: "Reconnecting…" }),
  ).toBeVisible();

  // Reactions wait for the homeserver, but the call can still be left
  await expect(page.getByRole("button", { name: "Reactions" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await page.getByRole("button", { name: "End call" }).click();
});
