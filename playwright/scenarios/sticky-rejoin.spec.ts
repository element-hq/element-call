/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test } from "@playwright/test";

import { AN_EMPTY_CALL, ScenarioHelpers } from "./scenario-helpers.ts";

// This issue occurs when a member leave but does not clean up their sticky event.
// If they rejoin they will use a new stickye key (stickyKey = member.id = UUID())
// We end up with two memberships with the same user and device id. This previously
// was a impossible case since that would be the same state event. Now its possible.
// We need to ALWAYS key by userId, deviceId and member.id. These tests check that.
test.describe("a rejoin after an improper leave does not crash EC", () => {
  test("for who sees the other come back", async ({ page }) => {
    await ScenarioHelpers.open(page, AN_EMPTY_CALL);
    await ScenarioHelpers.joinCall(page, "Pevara", { mode: "sticky" });
    await ScenarioHelpers.expectVideoTilesCount(page, 2);

    await page.evaluate(() => {
      const { backend, person } = window.scenario!;
      const pevara = person("Pevara");
      // Gone without a leave, and back on the same device
      backend.vanish(pevara);
      backend.joinCall(pevara, { mode: "sticky", memberId: "rejoined" });
    });

    // One of them stays waiting for media, so not `expectVideoTilesCount`
    await expect(page.getByTestId("videoTile")).toHaveCount(3);
  });

  test("for who comes back", async ({ page }) => {
    await ScenarioHelpers.open(page, AN_EMPTY_CALL, {
      setup: ({ backend, person }) => {
        backend.joinCall(person("Androl"), { mode: "sticky" });
        // What my earlier, improperly left session left behind
        backend.sendRTCMembership(backend.me, {
          mode: "sticky",
          memberId: "left-behind",
        });
      },
    });

    await expect(page.getByTestId("videoTile")).toHaveCount(2);
    await expect(
      page.getByTestId("name_tag").getByText("Androl"),
    ).toBeVisible();
  });
});
