/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode, useRef } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { VideoButton } from "../button";
import { LowBandwidthIndicator } from "./LowBandwidthIndicator";
import { type LowBandwidthIndicatorViewModel } from "./LowBandwidthIndicatorViewModel";

/**
 * The indicator on its own, with a camera button for focus to land on once
 * Cancel removes it. Its place in the call is in the CallFooter stories.
 */
function LowBandwidthIndicatorStoryWrapper(
  vm: LowBandwidthIndicatorViewModel,
): ReactNode {
  const cameraButtonRef = useRef<HTMLButtonElement>(null);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "var(--cpd-space-4x)",
      }}
    >
      <LowBandwidthIndicator vm={vm} focusAfterCancel={cameraButtonRef} />
      <VideoButton ref={cameraButtonRef} enabled={false} />
    </div>
  );
}

const meta = {
  component: LowBandwidthIndicatorStoryWrapper,
  args: { cancel: fn() },
} satisfies Meta<typeof LowBandwidthIndicatorStoryWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId("low-bandwidth-indicator"),
    ).toHaveTextContent("Low bandwidth mode");
    await userEvent.click(
      canvas.getByRole("button", { name: "Cancel Low bandwidth mode" }),
    );
    await expect(args.cancel).toHaveBeenCalled();
  },
};

export const CancelFromTheKeyboard: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole("button", { name: "Cancel Low bandwidth mode" }).focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.cancel).toHaveBeenCalled();
    // Focus waits on the camera button, for when the indicator goes
    await expect(
      canvas.getByRole("switch", { name: "Start video" }),
    ).toHaveFocus();
  },
};

export const Narrow: Story = {
  globals: { viewport: { value: "mobile2" } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("button", {
        name: "Cancel Low bandwidth mode",
      }),
    ).toBeVisible();
  },
};
