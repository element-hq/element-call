/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, type Page, test, type WebSocketRoute } from "@playwright/test";

import { SpaHelpers } from "./spa-helpers.ts";

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Shares a fake screen",
);

/**
 * Lets the page reach the SFU until cut: then its signalling connection
 * closes, and every new one is refused, as when the SFU is out of reach.
 */
async function sfuSwitch(page: Page): Promise<{ cut: () => Promise<void> }> {
  let down = false;
  const open: WebSocketRoute[] = [];
  await page.routeWebSocket(/livekit\/sfu\/rtc/, async (ws) => {
    if (down) return ws.close();
    ws.connectToServer();
    open.push(ws);
  });
  return {
    cut: async (): Promise<void> => {
      down = true;
      await Promise.all(open.map(async (ws) => ws.close()));
    },
  };
}

/** The states of the screen capture tracks the page has started. */
async function captureStates(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window as unknown as { captures: MediaStreamTrack[] }).captures.map(
      (track) => track.readyState,
    ),
  );
}

test("a screen share can be stopped while the SFU is out of reach", async ({
  page,
}) => {
  test.slow();
  // Keep hold of each screen capture, to see whether it really stops
  await page.addInitScript(() => {
    const captures: MediaStreamTrack[] = [];
    (window as unknown as { captures: MediaStreamTrack[] }).captures = captures;
    const getDisplayMedia = navigator.mediaDevices.getDisplayMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      const stream = await getDisplayMedia(options);
      captures.push(...stream.getTracks());
      return stream;
    };
  });
  const sfu = await sfuSwitch(page);

  await page.goto("/");
  await SpaHelpers.createCall(page, "Alice", "SFU down");
  await page.getByTestId("lobby_joinCall").click();
  await expect(page.getByTestId("name_tag")).toContainText("Alice");

  const share = page.getByTestId("incall_screenshare");
  await share.click();
  await expect(share).toBeChecked();
  await expect.poll(async () => captureStates(page)).toContain("live");

  await sfu.cut();
  await expect(
    page.getByTestId("videoTile").getByRole("img", { name: "Reconnecting…" }),
  ).toBeVisible();

  // The user stops sharing: the capture ends though the SFU can't be told,
  // well before LiveKit gives up on the SFU and stops every track itself
  await expect(share).not.toHaveAttribute("aria-disabled", "true");
  await share.click();
  await expect(share).not.toBeChecked({ timeout: 5000 });
  await expect
    .poll(async () => captureStates(page), { timeout: 5000 })
    .not.toContain("live");
  // Without the SFU there was nothing to fail
  await page.waitForTimeout(2000);
  await expect(page.getByText("Could not start screen sharing")).toHaveCount(0);
});
