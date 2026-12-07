/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test } from "@playwright/test";

import { createUserAndRoom, resizeContainer, startHarness } from "./harness.ts";

/**
 * In Matrix 2.0 mode the membership is a sticky event, sent through the host's
 * own client. One that fails must not leave the room blocked for the next.
 */

test.describe.configure({ timeout: 180_000 });

// Sent as it is, not scheduled by the homeserver as the delayed leave is
const MEMBERSHIP_SEND =
  /\/_matrix\/client\/v3\/rooms\/[^/]+\/send\/m\.rtc\.member\/[^?]+\?(?!.*msc4140\.delay)/;

test("joins although its first membership is rate limited", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "matrix-setting-matrix-rtc-mode",
      JSON.stringify("matrix_2_0"),
    ),
  );
  const { username, roomId } = await createUserAndRoom("stickyratelimit");
  const pane = (await startHarness(page, username, roomId)).first();
  await resizeContainer(pane.getByTestId("call-container"), {
    width: 900,
    height: 640,
  });

  let rateLimited = 0;
  await page.route(MEMBERSHIP_SEND, async (route) => {
    if (route.request().method() !== "PUT" || rateLimited > 0)
      return route.fallback();
    rateLimited++;
    await route.fulfill({
      status: 429,
      json: {
        errcode: "M_LIMIT_EXCEEDED",
        error: "Too Many Requests",
        retry_after_ms: 500,
      },
    });
  });
  const sent = page.waitForResponse(
    (response) =>
      MEMBERSHIP_SEND.test(response.url()) &&
      response.request().method() === "PUT" &&
      response.ok(),
    { timeout: 30_000 },
  );

  await pane.getByTestId("lobby_joinCall").click({ timeout: 60_000 });

  await sent;
  expect(rateLimited).toBe(1);
  await expect(pane.getByTestId("footer-container")).toBeVisible();
});
