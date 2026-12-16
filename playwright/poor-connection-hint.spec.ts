/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, type Page, test } from "@playwright/test";

import { SpaHelpers } from "./spa-helpers.ts";

test.describe("Poor connection hint", () => {
  test.slow();

  test("does not come up in a healthy three-person call with every camera on", async ({
    browser,
  }) => {
    const alice = await (await browser.newContext()).newPage();
    await alice.goto("/");
    await SpaHelpers.createCall(alice, "Alice", "Poor connection", true);
    const inviteLink = await SpaHelpers.getCallInviteLink(alice);
    const others: Page[] = [];
    for (const name of ["Bob", "Carol"]) {
      const page = await (await browser.newContext()).newPage();
      await SpaHelpers.joinCallFromInviteLink(page, inviteLink, name);
      others.push(page);
    }
    await SpaHelpers.expectVideoTilesCount(alice, 3);
    for (const page of [alice, ...others])
      await expect(
        page.getByRole("switch", { name: "Stop video" }),
      ).toBeVisible();

    // The SFU rates every 5 s and a pill stays at least 10 s, so sampling
    // every 2 s over three reports cannot miss one
    for (let elapsed = 0; elapsed < 16_000; elapsed += 2_000) {
      for (const page of [alice, ...others])
        await expect(page.getByTestId("poor-connection-hint")).toHaveCount(0);
      await alice.waitForTimeout(2_000);
    }
  });

  test("stays off after a reload once turned off", async ({ page }) => {
    await page.goto("/");
    await SpaHelpers.createCall(page, "Alice", "Poor connection setting", true);
    const hintSetting = page.getByRole("checkbox", {
      name: "Poor connection hint",
    });

    await openPreferences(page);
    await expect(hintSetting).toBeChecked();
    await hintSetting.uncheck();

    await page.reload();
    await page.getByTestId("lobby_joinCall").click();
    await openPreferences(page);
    await expect(hintSetting).not.toBeChecked();
  });
});

async function openPreferences(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "Settings" })
    .filter({ visible: true })
    .first()
    .click();
  await page.getByRole("tab", { name: "Preferences" }).click();
}
