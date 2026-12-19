/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { FeedbackModal } from "./FeedbackModal";
import { constant } from "./state/Behavior";

const meta = {
  component: FeedbackModal,
  tags: ["!autodocs"], // Modals don't fit well into a docs page
} satisfies Meta<typeof FeedbackModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    vm: {
      open$: constant(true),
      dismiss: fn(),
      reportIssue: fn(),
      submit: fn(),
    },
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await expect(args.vm.dismiss).toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole("button", { name: "report an issue" }),
    );
    await expect(args.vm.reportIssue).toHaveBeenCalled();

    await userEvent.click(screen.getByRole("radio", { name: "5 stars" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: "General feedback" }),
      "Keep it up!",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Send feedback" }),
    );
    await expect(args.vm.submit).toHaveBeenCalledWith({
      starRating: 5,
      feedback: "Keep it up!",
    });
    const toast = screen.queryByRole("dialog", { name: "Feedback sent" });
    if (toast) await userEvent.click(toast); // Dismiss toast if still open
  },
};
