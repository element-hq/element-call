/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, type Page, test } from "@playwright/test";

test("a blocked camera says so, in the lobby and the call, until it is allowed", async ({
  page,
}) => {
  await blockCamera(page);
  await page.goto("/");
  await page.getByTestId("home_callName").fill("No permission");
  await page.getByTestId("home_displayName").fill("Alice");
  await page.getByTestId("home_go").click();
  await expect(page.getByTestId("lobby_joinCall")).toBeVisible();

  // The microphone opens all the same
  await expect(
    page.getByRole("switch", { name: "Mute microphone" }),
  ).not.toHaveAttribute("aria-disabled", "true");
  await expectCameraExplainsNoPermission(page);

  await page.getByTestId("lobby_joinCall").click();
  await expect(page.getByTestId("incall_leave")).toBeVisible();
  await expectCameraExplainsNoPermission(page);

  // As the user allows it in the browser's settings
  await page.evaluate(() => window.allowCamera!());
  const camera = page.getByRole("switch", { name: "Start video" });
  await expect(camera).not.toHaveAttribute("aria-disabled", "true");
  await camera.click();
  await expect(page.getByRole("switch", { name: "Stop video" })).toBeVisible();
});

async function expectCameraExplainsNoPermission(page: Page): Promise<void> {
  const camera = page.getByRole("switch", { name: "Start video" });
  await expect(camera).toHaveAttribute("aria-disabled", "true");
  // Pressable all the same, to say why
  await camera.click({ force: true });
  const dialog = page.getByRole("dialog", { name: "No permission" });
  await expect(dialog).toContainText(
    "You need to give the app permission to access the camera.",
  );
  // No host offers a way to its settings yet
  await expect(
    dialog.getByRole("button", { name: "Update settings" }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
}

/**
 * Has the browser answer that the camera is blocked until `allowCamera` is
 * called: the test browsers grant every device, and can't be told otherwise.
 */
async function blockCamera(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const status = Object.assign(new EventTarget(), {
      state: "denied" as PermissionState,
    });
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = async (
      descriptor,
    ): Promise<PermissionStatus> =>
      descriptor.name === "camera"
        ? (status as unknown as PermissionStatus)
        : query(descriptor);
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (
      constraints,
    ): Promise<MediaStream> =>
      constraints?.video && status.state === "denied"
        ? Promise.reject(
            new DOMException("Permission denied", "NotAllowedError"),
          )
        : getUserMedia(constraints);
    window.allowCamera = (): void => {
      status.state = "granted";
      status.dispatchEvent(new Event("change"));
    };
  });
}

declare global {
  interface Window {
    allowCamera?: () => void;
  }
}
