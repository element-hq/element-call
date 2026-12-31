/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode, useRef, useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { type LowBandwidthIndicatorViewModel } from "../state/LowBandwidthIndicatorViewModel";
import { LowBandwidthIndicator } from "./LowBandwidthIndicator";

/**
 * The indicator on its own, with a stand-in for where focus lands once Cancel
 * removes it (the camera button, in a call). Cancel turns the mode off here as
 * it does in a call, and a button brings it back. Its place in the call is in
 * the CallFooter stories.
 */
function LowBandwidthIndicatorStoryWrapper({
  cancel,
}: LowBandwidthIndicatorViewModel): ReactNode {
  const focusTargetRef = useRef<HTMLButtonElement>(null);
  const [on, setOn] = useState(true);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "var(--cpd-space-4x)",
      }}
    >
      {on ? (
        <LowBandwidthIndicator
          vm={{
            cancel: (): void => {
              cancel();
              setOn(false);
            },
          }}
          focusAfterCancel={focusTargetRef}
        />
      ) : (
        <button type="button" onClick={(): void => setOn(true)}>
          Turn Low bandwidth mode back on
        </button>
      )}
      <button
        ref={focusTargetRef}
        type="button"
        style={{ border: "1px dashed currentColor", padding: "8px 16px" }}
      >
        Focus target after Cancel
      </button>
    </div>
  );
}

const meta = {
  component: LowBandwidthIndicatorStoryWrapper,
  args: { cancel: fn() },
} satisfies Meta<typeof LowBandwidthIndicatorStoryWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Cancel turns the mode off, and focus moves to the target. */
export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId("low-bandwidth-indicator"),
    ).toHaveTextContent("Low bandwidth mode");
    await userEvent.tab();
    await expect(
      canvas.getByRole("button", { name: "Cancel Low bandwidth mode" }),
    ).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(args.cancel).toHaveBeenCalled();
    await expect(canvas.queryByTestId("low-bandwidth-indicator")).toBeNull();
    await expect(
      canvas.getByRole("button", { name: "Focus target after Cancel" }),
    ).toHaveFocus();
  },
};
