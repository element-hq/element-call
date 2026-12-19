/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";

import { MediaDevicesContext } from "./MediaDevicesContext";
import { constant } from "./state/Behavior";
import { type MediaDevices } from "./state/MediaDevices";
import { BackgroundEffectsProvider } from "./tracks/BackgroundEffectsContext";
import { VideoControlsModal } from "./VideoControlsModal";

const meta = {
  component: VideoControlsModal,
  tags: ["!autodocs"], // Modals don't fit well into a docs page
  decorators: [
    (Story) => (
      <MediaDevicesContext
        value={
          {
            requestDeviceNames: fn(),
            videoInput: {
              available$: constant(
                new Map([
                  ["built_in", { type: "name", name: "Built-in webcam" }],
                  ["procam", { type: "name", name: "ProCam® 360" }],
                ]),
              ),
              selected$: constant({ id: "built_in" }),
              select: fn(),
            },
          } satisfies Partial<MediaDevices> as Partial<MediaDevices> as MediaDevices
        }
      >
        <BackgroundEffectsProvider
          effects={{
            state$: constant({ supported: true, processor: undefined }),
          }}
        >
          <Story />
        </BackgroundEffectsProvider>
      </MediaDevicesContext>
    ),
  ],
} satisfies Meta<typeof VideoControlsModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    vm: {
      open$: constant(true),
      dismiss: fn(),
    },
  },
};
