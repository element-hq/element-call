/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type VideoMediaTrack } from "@element-hq/matrixrtc-sdk";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { MicOnSolidIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { expect, screen, userEvent, within } from "storybook/test";

import { MediaView } from "./MediaView";

/** The tile at the size its layout would give it. */
function MediaViewStoryWrapper(
  props: ComponentProps<typeof MediaView>,
): ReactNode {
  return (
    <MediaView
      {...props}
      style={
        {
          inlineSize: props.targetWidth,
          blockSize: props.targetHeight,
          "--media-view-border-radius": "var(--cpd-space-4x)",
        } as CSSProperties
      }
    />
  );
}

const meta = {
  component: MediaViewStoryWrapper,
  args: {
    targetWidth: 213,
    targetHeight: 160,
    video: undefined,
    videoEnabled: false,
    mirror: false,
    userId: "@alice:example.org",
    displayName: "You",
    mxcAvatarUrl: undefined,
    unencryptedWarning: false,
    showNameTags: true,
    nameTagLeadingIcon: (
      <MicOnSolidIcon
        width={20}
        height={20}
        role="img"
        aria-label="Microphone on"
      />
    ),
    focusable: true,
    reconnecting: false,
  },
  argTypes: {
    reconnecting: { control: "boolean" },
    reconnectingTooltip: { control: "text" },
    showNameTags: { control: "boolean" },
    nameTagLeadingIcon: { control: false },
  },
} satisfies Meta<typeof MediaViewStoryWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Connected: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("name_tag")).toHaveTextContent("You");
    await expect(
      canvas.getByRole("img", { name: "Microphone on" }),
    ).toBeVisible();
    await expect(
      canvas.queryByRole("img", { name: "Reconnecting…" }),
    ).toBeNull();
  },
};

export const Reconnecting: Story = {
  args: { reconnecting: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const spinner = canvas.getByRole("img", { name: "Reconnecting…" });
    const name = canvas.getByTestId("name_tag");
    await expect(spinner).toBeVisible();
    await expect(spinner.getBoundingClientRect().right).toBeLessThanOrEqual(
      name.getBoundingClientRect().left,
    );
    await expect(
      canvas.queryByRole("img", { name: "Microphone on" }),
    ).toBeNull();
  },
};

export const ReconnectingWithTooltip: Story = {
  args: {
    reconnecting: true,
    reconnectingTooltip: "Your connection was lost. Trying to reconnect.",
  },
  play: async ({ canvasElement, args }) => {
    await userEvent.hover(
      within(canvasElement).getByRole("img", { name: "Reconnecting…" }),
    );
    await expect(await screen.findByRole("tooltip")).toHaveTextContent(
      args.reconnectingTooltip!,
    );
  },
};

export const ReconnectingOverAvatar: Story = {
  args: {
    reconnecting: true,
    showNameTags: false,
    targetWidth: 328,
    targetHeight: 560,
  },
  globals: { viewport: { value: "mobile2" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const avatar = canvas.getByRole("img", { name: "@alice:example.org" });
    await expect(canvas.queryByTestId("name_tag")).toBeNull();
    await expect(avatar).toHaveStyle({ opacity: "0.5" });
    await expectSpinnerCentredOn(canvas, avatar);
  },
};

export const ReconnectingInPlaceOfVideo: Story = {
  args: {
    reconnecting: true,
    showNameTags: false,
    targetWidth: 88,
    targetHeight: 132,
    video: {
      source: "camera",
      attach: () => {},
      detach: () => {},
    } as unknown as VideoMediaTrack,
    videoEnabled: true,
  },
  globals: { viewport: { value: "mobile2" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByTestId("name_tag")).toBeNull();
    await expect(
      canvas.queryByRole("img", { name: "@alice:example.org" }),
    ).toBeNull();
    await expectSpinnerCentredOn(canvas, canvas.getByTestId("videoTile"));
  },
};

async function expectSpinnerCentredOn(
  canvas: ReturnType<typeof within>,
  target: HTMLElement,
): Promise<void> {
  const bounds = target.getBoundingClientRect();
  const spinner = canvas
    .getByRole("img", { name: "Reconnecting…" })
    .getBoundingClientRect();
  await expect(spinner.left + spinner.width / 2).toBeCloseTo(
    bounds.left + bounds.width / 2,
    0,
  );
  await expect(spinner.top + spinner.height / 2).toBeCloseTo(
    bounds.top + bounds.height / 2,
    0,
  );
}
