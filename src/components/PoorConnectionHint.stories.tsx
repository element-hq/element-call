/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { type JSX, type ReactNode, useState } from "react";
import { BehaviorSubject } from "rxjs";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { PoorConnectionHint } from "./PoorConnectionHint";

/**
 * The pill on its own, at the bottom of the page as in a call, so that its
 * panel opens upwards. The pill opens and closes its panel. Its place in the
 * call is in the CallFooter stories.
 */
function PoorConnectionHintStoryWrapper({
  setPanelOpen,
  turnOnLowBandwidth,
}: {
  setPanelOpen: (open: boolean) => void;
  turnOnLowBandwidth: () => void;
}): ReactNode {
  const [panelOpen$] = useState(() => new BehaviorSubject(false));
  return (
    <PoorConnectionHint
      vm={{
        panelOpen$,
        // As the view model does, take the new state and drop the event
        setPanelOpen: (open) => {
          setPanelOpen(open);
          panelOpen$.next(open);
        },
        turnOnLowBandwidth,
      }}
    />
  );
}

const meta = {
  component: PoorConnectionHintStoryWrapper,
  args: {
    setPanelOpen: fn(),
    turnOnLowBandwidth: fn(),
  },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story): JSX.Element => (
      <div
        style={{
          blockSize: "100vh",
          display: "flex",
          flexDirection: "column",
          justifyContent: "end",
          alignItems: "center",
          paddingBlockEnd: "var(--cpd-space-10x)",
          boxSizing: "border-box",
        }}
      >
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PoorConnectionHintStoryWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

const pillName = "Poor connection More info";

/** The pill opens its panel above it, and Close shuts it. */
export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    // The panel is portalled to the document
    const body = within(canvasElement.ownerDocument.body);
    const pill = canvas.getByRole("button", { name: pillName });
    await expect(pill).toHaveAttribute("aria-haspopup", "dialog");

    await userEvent.click(pill);
    await expect(args.setPanelOpen).toHaveBeenCalledWith(true);
    let panel = await body.findByRole("dialog", { name: "Poor connection" });
    await expect(panel).toHaveTextContent(
      "Turn on Low bandwidth mode to improve call performance.",
    );
    // Once it has slid into place
    await waitFor(async () =>
      expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        pill.getBoundingClientRect().top,
      ),
    );

    await userEvent.click(within(panel).getByRole("button", { name: "Close" }));
    await expect(args.setPanelOpen).toHaveBeenCalledWith(false);
    await waitFor(async () => expect(body.queryByRole("dialog")).toBeNull());

    await userEvent.click(pill);
    panel = await body.findByRole("dialog", { name: "Poor connection" });
    await userEvent.click(
      within(panel).getByRole("button", { name: "Low bandwidth mode" }),
    );
    await expect(args.turnOnLowBandwidth).toHaveBeenCalledOnce();
  },
};

export const Narrow: Story = {
  globals: { viewport: { value: "mobile2" } },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: pillName }),
    );
    const body = within(canvasElement.ownerDocument.body);
    const turnOn = await body.findByRole("button", {
      name: "Low bandwidth mode",
    });
    // Once it has faded in
    await waitFor(async () => expect(turnOn).toBeVisible());
  },
};
