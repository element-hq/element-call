/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@vector-im/compound-web";
import { type ReactNode, useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import {
  NoPermissionPopover,
  type NoPermissionPopoverProps,
} from "./NoPermissionPopover";

/** Holds the open state, so the popover opens and closes as in a call. */
function NoPermissionPopoverStoryWrapper(
  props: Omit<NoPermissionPopoverProps, "trigger" | "open" | "onOpenChange">,
): ReactNode {
  const [open, setOpen] = useState(true);
  return (
    <div style={{ paddingBlockStart: 240 }}>
      <NoPermissionPopover
        {...props}
        trigger={<Button>Open</Button>}
        open={open}
        onOpenChange={setOpen}
      />
    </div>
  );
}

const meta = {
  component: NoPermissionPopoverStoryWrapper,
  argTypes: {
    kind: { control: "radio", options: ["audio", "video"] },
    onUpdateSettings: {
      control: { type: "select" },
      options: ["MockedCallback", "undefined"],
      mapping: { MockedCallback: fn(), undefined: undefined },
    },
    onTryAgain: {
      control: { type: "select" },
      options: ["MockedCallback", "undefined"],
      mapping: { MockedCallback: fn(), undefined: undefined },
    },
  },
} satisfies Meta<typeof NoPermissionPopoverStoryWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Camera: Story = {
  args: {
    kind: "video",
    onUpdateSettings: fn(),
    onTryAgain: undefined,
  },
  play: async ({ args }) => {
    const dialog = await within(document.body).findByRole("dialog", {
      name: "No permission",
    });
    await expect(dialog).toHaveTextContent(
      "You need to give the app permission to access the camera.",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Update settings" }),
    );
    await expect(args.onUpdateSettings).toHaveBeenCalled();

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Close" }),
    );
    await waitFor(async () =>
      expect(within(document.body).queryByRole("dialog")).toBeNull(),
    );
  },
};

export const Microphone: Story = {
  args: {
    kind: "audio",
    onUpdateSettings: fn(),
    onTryAgain: undefined,
  },
  play: async () => {
    await expect(
      await within(document.body).findByRole("dialog", {
        name: "No permission",
      }),
    ).toHaveTextContent(
      "You need to give the app permission to access the microphone.",
    );
  },
};

/** Where there is no settings page to go to, there is no button. */
export const WithoutUpdateSettings: Story = {
  args: {
    kind: "video",
    onUpdateSettings: undefined,
    onTryAgain: undefined,
  },
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", {
      name: "No permission",
    });
    await expect(
      within(dialog).queryByRole("button", { name: "Update settings" }),
    ).toBeNull();
  },
};

/** Where the browser can't say whether the user has allowed it since. */
export const TryAgain: Story = {
  args: {
    kind: "video",
    onUpdateSettings: undefined,
    onTryAgain: fn(),
  },
  play: async ({ args }) => {
    const dialog = await within(document.body).findByRole("dialog", {
      name: "No permission",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Try again" }),
    );
    await expect(args.onTryAgain).toHaveBeenCalled();
  },
};
