/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, userEvent, waitFor, within } from "storybook/test";

/**
 * Checks, in a story, that a button whose action is unavailable stays
 * reachable and says why with every input it accepts, and never acts.
 *
 * @param touch - Tap it as a touch screen does, which has no hover or focus
 *   to show the reason first.
 */
export async function expectExplainsUnavailable(
  button: HTMLElement,
  description: string,
  acted: () => unknown,
  { touch = false }: { touch?: boolean } = {},
): Promise<void> {
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).not.toHaveAttribute("disabled");
  await expect(button).toHaveAttribute("aria-checked", "false");
  await expect(button).toHaveAccessibleDescription(description);

  if (!touch) {
    await userEvent.hover(button);
    await expectTooltip(description);
    await userEvent.unhover(button);
    await expectNoTooltip();

    await expect(button.tabIndex).toBe(0);
    button.focus();
    await expectTooltip(description);
    await userEvent.keyboard("{Escape}");
    await expectNoTooltip();
    button.blur();
  }

  if (touch)
    await userEvent.pointer([
      { keys: "[TouchA]", target: button },
      { keys: "[/TouchA]", target: button },
    ]);
  else await userEvent.click(button);
  await expectTooltip(description);
  await expect(liveRegionTexts()).toContain(description);
  await expect(acted).not.toHaveBeenCalled();
}

async function expectTooltip(description: string): Promise<void> {
  const tooltip = await within(document.body).findByRole("tooltip");
  await expect(tooltip).toHaveTextContent(description);
  // Not cut short by the tooltip's line clamp
  const text = tooltip.querySelector("span")!;
  await expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight + 1);
}

async function expectNoTooltip(): Promise<void> {
  await waitFor(async () =>
    expect(within(document.body).queryByRole("tooltip")).toBeNull(),
  );
}

function liveRegionTexts(): string[] {
  return [...document.querySelectorAll('[aria-live="polite"]')].map((region) =>
    region.textContent.trim(),
  );
}
