/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, userEvent, waitFor, within } from "storybook/test";

/**
 * Checks, in a story, that a device's button the app may not use stays
 * reachable, opens the "No permission" popover instead of turning the device
 * on, and that the popover's button takes the user to the settings.
 */
export async function expectExplainsNoPermission(
  button: HTMLElement,
  description: string,
  toggle: () => unknown,
  openPermissionSettings: () => unknown,
): Promise<void> {
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).not.toHaveAttribute("disabled");
  await expect(button).toHaveAttribute("aria-checked", "false");

  await userEvent.click(button);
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
