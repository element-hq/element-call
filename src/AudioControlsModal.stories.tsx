/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { NEVER } from "rxjs";
import { fn } from "storybook/test";

import { AudioControlsModal } from "./AudioControlsModal";
import { MediaDevicesContext } from "./MediaDevicesContext";
import { type AudioControlsModalViewModel } from "./state/AudioControlsModalViewModel";
import { constant } from "./state/Behavior";
import { type MediaDevices } from "./state/MediaDevices";

const meta = {
  component: AudioControlsModal,
  tags: ["!autodocs"], // Modals don't fit well into a docs page
  decorators: [
    (Story) => (
      <MediaDevicesContext
        value={
          {
            requestDeviceNames: fn(),
            audioInput: {
              available$: constant(
                new Map([
                  ["built_in", { type: "name", name: "Built-in microphone" }],
                  ["headset", { type: "name", name: "Headset" }],
                ]),
              ),
              selected$: constant({
                id: "built_in",
                hardwareDeviceChange$: NEVER,
              }),
              select: fn(),
            },
            audioOutput: {
              available$: constant(
                new Map([
                  ["built_in", { type: "name", name: "Built-in speaker" }],
                  ["headset", { type: "name", name: "Headset" }],
                ]),
              ),
              selected$: constant({ id: "headset", virtualEarpiece: false }),
              select: fn(),
            },
          } satisfies Partial<MediaDevices> as Partial<MediaDevices> as MediaDevices
        }
      >
        <Story />
      </MediaDevicesContext>
    ),
  ],
} satisfies Meta<typeof AudioControlsModal>;

export default meta;
type Story = StoryObj<typeof meta>;

const defaultVm: AudioControlsModalViewModel = {
  type: "modal",
  open$: constant(true),
  dismiss: fn(),
  controlledAudioDevices: false,
};

export const Default: Story = {
  args: { vm: defaultVm },
};

export const ControlledDevices: Story = {
  args: { vm: { ...defaultVm, controlledAudioDevices: true } },
};
