/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, fn, userEvent, within } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { ReactionPopupMenu } from "./ReactionToggleButton";

const meta = {
  component: ReactionPopupMenu,
  args: {
    sendReaction: fn(),
    toggleRaisedHand: fn(),
    isHandRaised: false,
    canReact: true,
  },
} satisfies Meta<typeof ReactionPopupMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText("Something went wrong")).toBeNull();
    await userEvent.click(canvas.getByText("👍"));
    await expect(args.sendReaction).toHaveBeenCalledOnce();
  },
};

export const RateLimited: Story = {
  args: {
    errorText: "You're reacting too quickly. Try again in a few seconds.",
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Something went wrong")).toBeVisible();
    await expect(canvas.getByText(args.errorText!)).toBeVisible();
    // Still offered: a reaction after the rate limit goes out
    await userEvent.click(canvas.getByText("👍"));
    await expect(args.sendReaction).toHaveBeenCalledOnce();
  },
};
