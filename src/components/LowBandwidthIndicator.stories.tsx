/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, fn, userEvent, within } from "storybook/test";
import { type JSX, type ReactNode, useRef } from "react";

import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  LowBandwidthIndicator,
  type LowBandwidthIndicatorSnapshot,
} from "./LowBandwidthIndicator";
import inCallViewStyles from "../room/InCallView.module.css";
import { useStaticViewModel } from "../state/ViewModel";
import { VideoButton } from "../button";

const footerHeight = 136;

/** The indicator at the bottom of a call, over a footer of the usual height. */
function LowBandwidthIndicatorStoryWrapper({
  footerShown,
  ...snapshot
}: LowBandwidthIndicatorSnapshot & { footerShown: boolean }): ReactNode {
  const vm = useStaticViewModel(snapshot);
  const cameraButtonRef = useRef<HTMLButtonElement>(null);
  if (snapshot.inline) {
    // Element Web's picture-in-picture window: the tile, then the indicator,
    // then the footer, in the call view's column
    return (
      <div
        className={inCallViewStyles.inRoom}
        style={{ inlineSize: 340, blockSize: 400 }}
      >
        <div data-testid="tile" style={{ flexGrow: 1 }} />
        <LowBandwidthIndicator vm={vm} footerHeight={null} />
        <div data-testid="footer" style={{ flexShrink: 0, blockSize: 96 }} />
      </div>
    );
  }
  return (
    <div className={inCallViewStyles.inRoom} style={{ position: "relative" }}>
      <LowBandwidthIndicator
        vm={vm}
        footerHeight={footerShown ? footerHeight : null}
        focusAfterCancel={cameraButtonRef}
      />
      {footerShown && (
        <div
          data-testid="footer"
          style={{
            position: "absolute",
            insetBlockEnd: 0,
            inlineSize: "100%",
            blockSize: footerHeight,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            outline: "1px dashed var(--cpd-color-border-interactive-primary)",
          }}
        >
          <VideoButton ref={cameraButtonRef} enabled={false} />
        </div>
      )}
    </div>
  );
}

const meta = {
  component: LowBandwidthIndicatorStoryWrapper,
  args: { shown: true, inline: false, cancel: fn(), footerShown: true },
  argTypes: {
    cancel: {
      control: { type: "select" },
      options: ["MockedCallback", "undefined"],
      mapping: { MockedCallback: fn(), undefined: undefined },
    },
  },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story): JSX.Element => (
      <div style={{ blockSize: "100vh" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof LowBandwidthIndicatorStoryWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AboveTheFooter: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const indicator = canvas.getByTestId("low-bandwidth-indicator");
    await expect(indicator).toHaveTextContent("Low bandwidth mode");
    await expect(indicator.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      canvas.getByTestId("footer").getBoundingClientRect().top,
    );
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
    // The indicator goes with the mode; focus waits on the camera button
    await expect(
      canvas.getByRole("switch", { name: "Start video" }),
    ).toHaveFocus();
  },
};

export const FooterHidden: Story = {
  args: { footerShown: false },
  play: async ({ canvasElement }) => {
    const indicator = within(canvasElement).getByTestId(
      "low-bandwidth-indicator",
    );
    await expect(indicator).toBeVisible();
    await expect(
      canvasElement.getBoundingClientRect().bottom -
        indicator.getBoundingClientRect().bottom,
    ).toBeLessThan(footerHeight);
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

export const PictureInPicture: Story = {
  args: { inline: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const indicator = canvas.getByTestId("low-bandwidth-indicator");
    const bounds = indicator.getBoundingClientRect();
    await expect(bounds.top).toBeGreaterThanOrEqual(
      canvas.getByTestId("tile").getBoundingClientRect().bottom,
    );
    await expect(bounds.bottom).toBeLessThanOrEqual(
      canvas.getByTestId("footer").getBoundingClientRect().top,
    );
    await expect(indicator.scrollWidth).toBeLessThanOrEqual(
      indicator.clientWidth,
    );
    await expect(
      canvas.getByRole("button", { name: "Cancel Low bandwidth mode" }),
    ).toBeVisible();
  },
};

export const WithoutControls: Story = {
  args: { cancel: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("low-bandwidth-indicator")).toBeVisible();
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};

export const Off: Story = {
  args: { shown: false },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByTestId("low-bandwidth-indicator"),
    ).toBeNull();
  },
};
