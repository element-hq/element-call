/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { type JSX, type ReactNode } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import inCallViewStyles from "../room/InCallView.module.css";
import { useStaticViewModel } from "../state/ViewModel";
import {
  PoorConnectionHint,
  type PoorConnectionHintSnapshot,
} from "./PoorConnectionHint";

const footerHeight = 136;

/** The pill at the bottom of a call, over a footer of the usual height. */
function PoorConnectionHintStoryWrapper({
  footerShown,
  announce,
  ...snapshot
}: PoorConnectionHintSnapshot & {
  footerShown: boolean;
  announce: (text: string) => void;
}): ReactNode {
  const vm = useStaticViewModel(snapshot);
  return (
    <div className={inCallViewStyles.inRoom} style={{ position: "relative" }}>
      <PoorConnectionHint
        vm={vm}
        footerHeight={footerShown ? footerHeight : null}
        announce={announce}
      />
      {footerShown && (
        <div
          data-testid="footer"
          style={{
            position: "absolute",
            insetBlockEnd: 0,
            inlineSize: "100%",
            blockSize: footerHeight,
            outline: "1px dashed var(--cpd-color-border-interactive-primary)",
          }}
        />
      )}
    </div>
  );
}

const meta = {
  component: PoorConnectionHintStoryWrapper,
  args: {
    shown: true,
    announcements: 1,
    panelOpen: false,
    setPanelOpen: fn(),
    turnOnLowBandwidth: fn(),
    footerShown: true,
    announce: fn(),
  },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story): JSX.Element => (
      <div style={{ blockSize: "100vh" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PoorConnectionHintStoryWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AboveTheFooter: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const pill = canvas.getByRole("button", {
      name: "Poor connection More info",
    });
    await expect(pill).toHaveAttribute("aria-haspopup", "dialog");
    await expect(pill.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      canvas.getByTestId("footer").getBoundingClientRect().top,
    );
    await expect(args.announce).toHaveBeenCalledWith(
      "Your connection is poor. Low bandwidth mode can improve the call.",
    );
    await userEvent.click(pill);
    await expect(args.setPanelOpen).toHaveBeenCalledWith(true);
  },
};

export const FooterHidden: Story = {
  args: { footerShown: false },
  play: async ({ canvasElement }) => {
    const pill = within(canvasElement).getByRole("button", {
      name: "Poor connection More info",
    });
    await expect(pill).toBeVisible();
    await expect(
      canvasElement.getBoundingClientRect().bottom -
        pill.getBoundingClientRect().bottom,
    ).toBeLessThan(footerHeight);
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

export const Hidden: Story = {
  args: { shown: false, announcements: 0 },
  play: async ({ args, canvasElement }) => {
    await expect(
      within(canvasElement).queryByTestId("poor-connection-hint"),
    ).toBeNull();
    await expect(args.announce).not.toHaveBeenCalled();
  },
};
