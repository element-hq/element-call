/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test, type Page } from "@playwright/test";

import { ScenarioHelpers } from "./scenario-helpers.ts";

// That a shared screen reaches the others through a real SFU is not what
// these can tell: they are about what the call view does with one.
test.describe("Sharing screen in group call", () => {
  test("keeps who shares in the grid", async ({ page }) => {
    // Alice and Bob are in the call, and nothing happens by itself
    await ScenarioHelpers.open(page, "the-connection-drops");
    await expect(page.locator("video")).toHaveCount(3);

    await page.getByRole("switch", { name: "Share screen" }).click();

    // 3 + the screen share
    await expect(page.locator("video")).toHaveCount(4);
    await expect(page.locator('video[data-source="screenShare"]')).toHaveCount(
      1,
    );
    await expectLayout(page, "Grid");
  });

  test("shows the others a shared screen in the spotlight, and a second one beside it", async ({
    page,
  }) => {
    // Alice shares her screen three seconds in
    await ScenarioHelpers.open(page, "someone-shares-their-screen");
    await expect(page.locator('video[data-source="screenShare"]')).toHaveCount(
      1,
      { timeout: 10_000 },
    );
    await expect(page.locator("video")).toHaveCount(4);
    await expectLayout(page, "Spotlight");

    await ScenarioHelpers.play(page, "bob-shares-too");

    // 3 + two screen shares
    await expect(page.locator("video")).toHaveCount(5);
    await expect(page.locator('video[data-source="screenShare"]')).toHaveCount(
      2,
    );
    // Expect 2 indicators at the bottom, the first of them shown
    const indicators = page.getByTestId("screenshare-indicator");
    await expect(indicators).toHaveCount(2);
    await expect(indicators.first()).toHaveAttribute("data-visible", "true");

    await page.getByRole("button", { name: "Next" }).click();
    await expect(indicators.nth(1)).toHaveAttribute("data-visible", "true");
    await expect(indicators.first()).toHaveAttribute("data-visible", "false");
    // There should be a prev button now
    await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
  });
});

async function expectLayout(
  page: Page,
  layout: "Grid" | "Spotlight",
): Promise<void> {
  await page.getByRole("button", { name: "Adjust view" }).click();
  await expect(page.getByRole("menuitemradio", { name: layout })).toBeChecked();
  await page.getByRole("menu").press("Escape");
}
