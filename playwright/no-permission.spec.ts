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
  ).toHaveAttribute("aria-checked", "true");
  await expectCameraExplainsNoPermission(page);

  await page.getByTestId("lobby_joinCall").click();
  await expect(page.getByTestId("incall_leave")).toBeVisible();
  await expectCameraExplainsNoPermission(page);

  // As the user allows it in the browser's settings
  await page.evaluate(() => window.allowCamera!());
  await page.getByRole("switch", { name: "Start video" }).click();
  await expect(page.getByRole("switch", { name: "Stop video" })).toBeVisible();
});

test("where the browser can't say, a refused camera can be asked for again", async ({
  page,
}) => {
  await blockCamera(page, { askable: false });
  await page.goto("/");
  await page.getByTestId("home_callName").fill("No permission");
  await page.getByTestId("home_displayName").fill("Alice");
  await page.getByTestId("home_go").click();
  await expect(page.getByTestId("lobby_joinCall")).toBeVisible();

  // The lobby's first open is refused
  await page.getByRole("button", { name: "Start video" }).click();
  const dialog = page.getByRole("dialog", { name: "No permission" });
  await expect(dialog).toContainText(
    "You need to give the app permission to access the camera.",
  );

  // As the user allows it in the browser's settings
  await page.evaluate(() => window.allowCamera!());
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("switch", { name: "Stop video" })).toBeVisible();
});

async function expectCameraExplainsNoPermission(page: Page): Promise<void> {
  // The switch is inert under a button that says why
  await expect(page.getByRole("switch", { name: "Start video" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Start video" }).click();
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
 * Has the browser refuse the camera until `allowCamera` is called: the test
 * browsers grant every device, and can't be told otherwise.
 *
 * @param askable - Whether the browser says, when asked, that the camera is
 *   blocked. False has it unable to say, as some browsers are.
 */
async function blockCamera(page: Page, { askable = true } = {}): Promise<void> {
  await page.addInitScript((askable) => {
    const status = Object.assign(new EventTarget(), {
      state: "denied" as PermissionState,
    });
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = async (
      descriptor,
    ): Promise<PermissionStatus> => {
      if (descriptor.name !== "camera") return query(descriptor);
      if (!askable) throw new TypeError("Unsupported permission name");
      return status as unknown as PermissionStatus;
    };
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
  }, askable);
}

declare global {
  interface Window {
    allowCamera?: () => void;
  }
}
