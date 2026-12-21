/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, userEvent, waitFor, within } from "storybook/test";

/**
 * Checks, in a story, that a device's switch the app may not use is off and
 * inert, that the button over it opens the "No permission" popover instead of
 * turning the device on, and that the popover's button takes the user to the
 * settings.
 *
 * @param overlay - The button over the switch, which opens the popover.
 */
export async function expectExplainsNoPermission(
  overlay: HTMLElement,
  description: string,
  toggle: () => unknown,
  openPermissionSettings: () => unknown,
): Promise<void> {
  const deviceSwitch = overlay.parentElement!.querySelector('[role="switch"]');
  await expect(deviceSwitch).toHaveAttribute("inert");
  await expect(deviceSwitch).toHaveAttribute("aria-checked", "false");
  await expect(overlay).toHaveAccessibleDescription("No permission");

  await userEvent.click(overlay);
  const dialog = await within(document.body).findByRole("dialog", {
    name: "No permission",
  });
  await expect(dialog).toHaveTextContent(description);
  await userEvent.click(
    within(dialog).getByRole("button", { name: "Update settings" }),
  );
  await expect(openPermissionSettings).toHaveBeenCalled();
  await expect(toggle).not.toHaveBeenCalled();

  await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  await waitFor(async () =>
    expect(within(document.body).queryByRole("dialog")).toBeNull(),
  );
}
