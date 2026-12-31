/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { type JSX, type ReactNode, useEffect, useState } from "react";
import { BehaviorSubject } from "rxjs";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { PoorConnectionHint } from "./PoorConnectionHint";

/**
 * The pill on its own, at the bottom of the page as in a call, so that its
 * panel opens upwards. Its place in the call is in the CallFooter stories.
 */
function PoorConnectionHintStoryWrapper({
  panelOpen,
  setPanelOpen,
  turnOnLowBandwidth,
}: {
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  turnOnLowBandwidth: () => void;
}): ReactNode {
  const [panelOpen$] = useState(() => new BehaviorSubject(panelOpen));
  useEffect(() => panelOpen$.next(panelOpen), [panelOpen$, panelOpen]);
  return (
    <PoorConnectionHint
      vm={{
        panelOpen$,
        // As the view model does, take the new state and drop the event
        setPanelOpen: (open) => setPanelOpen(open),
        turnOnLowBandwidth,
      }}
    />
  );
}

const meta = {
  component: PoorConnectionHintStoryWrapper,
  args: {
    panelOpen: false,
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

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const pill = within(canvasElement).getByRole("button", {
      name: "Poor connection More info",
    });
    await expect(pill).toHaveAttribute("aria-haspopup", "dialog");
    await userEvent.click(pill);
    await expect(args.setPanelOpen).toHaveBeenCalledWith(true);
  },
};

export const PanelOpen: Story = {
  args: { panelOpen: true },
  play: async ({ args, canvasElement }) => {
    // The panel is portalled to the document
    const body = within(canvasElement.ownerDocument.body);
    const panel = await body.findByRole("dialog", { name: "Poor connection" });
    await expect(panel).toHaveTextContent(
      "Turn on Low bandwidth mode to improve call performance.",
    );
    await expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      within(canvasElement)
        .getByRole("button", { name: "Poor connection More info" })
        .getBoundingClientRect().top,
    );
    await userEvent.click(
      within(panel).getByRole("button", { name: "Low bandwidth mode" }),
    );
    await expect(args.turnOnLowBandwidth).toHaveBeenCalledOnce();
    await userEvent.click(within(panel).getByRole("button", { name: "Close" }));
    await waitFor(async () =>
      expect(args.setPanelOpen).toHaveBeenCalledWith(false),
    );
  },
};

export const Narrow: Story = {
  args: { panelOpen: true },
  globals: { viewport: { value: "mobile2" } },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await body.findByRole("button", { name: "Low bandwidth mode" }),
    ).toBeVisible();
  },
};
