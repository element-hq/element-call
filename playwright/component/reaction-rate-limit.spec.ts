/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, type Request, test } from "@playwright/test";

import { createUserAndRoom, resizeContainer, startHarness } from "./harness.ts";

/**
 * A reaction goes out through the host's own client, whose send queue the
 * host's messages share. One that fails must not leave the room blocked.
 */

test.describe.configure({ timeout: 180_000 });

const ROOM_SEND = /\/_matrix\/client\/v3\/rooms\/[^/]+\/send\//;

test("a rate limited reaction holds back only until the rate limit is over", async ({
  page,
}) => {
  const { username, roomId } = await createUserAndRoom("ratelimit");
  const pane = (await startHarness(page, username, roomId)).first();
  await resizeContainer(pane.getByTestId("call-container"), {
    width: 900,
    height: 640,
  });
  await pane.getByTestId("lobby_joinCall").click({ timeout: 60_000 });
  await expect(pane.getByTestId("footer-container")).toBeVisible({
    timeout: 60_000,
  });

  const picker = pane.getByRole("dialog", { name: "Pick reaction" });
  const slowDown = picker.getByText(
    "You're reacting too quickly. Try again in a few seconds.",
  );
  const react = async (emoji: string): Promise<void> => {
    await pane.getByRole("button", { name: "Reactions" }).click();
    await picker.getByText(emoji, { exact: true }).click();
  };
  const closePicker = async (): Promise<void> => {
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
  };

  // Our membership event has to be known before we can react to it
  await expect(async () => {
    if (await picker.isVisible()) await closePicker();
    await react("🐶");
    await expect(picker).toBeHidden({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });

  // The client retries a rate limited send four times, waiting as long as
  // each answer says, and gives up on the fifth. That last answer is the one
  // Element Call is left to honour.
  let rateLimited = 0;
  await page.route(ROOM_SEND, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    rateLimited++;
    await route.fulfill({
      status: 429,
      json: {
        errcode: "M_LIMIT_EXCEEDED",
        error: "Too Many Requests",
        retry_after_ms: rateLimited < 5 ? 100 : 4000,
      },
    });
  });
  await react("👍");
  await expect(slowDown).toBeVisible();
  expect(rateLimited).toBe(5);
  await page.unrouteAll();

  const sends: Request[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && ROOM_SEND.test(request.url()))
      sends.push(request);
  });

  // Not yet: held back without asking the homeserver
  await closePicker();
  await react("🎉");
  await expect(slowDown).toBeVisible();
  expect(sends).toHaveLength(0);

  // Once the rate limit is over, the unsent reaction is not in the way
  await closePicker();
  await expect(async () => {
    if (await picker.isVisible()) await closePicker();
    await react("👏");
    await expect(picker).toBeHidden({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  expect(sends).toHaveLength(1);
});
