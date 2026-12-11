/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, fn, userEvent, within } from "storybook/test";
import { type ReactNode, useMemo } from "react";
import { type MatrixClient } from "matrix-js-sdk";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { SettingsModal } from "./SettingsModal";
import { MediaDevicesContext } from "../MediaDevicesContext";
import { MediaDevices } from "../state/MediaDevices";
import { globalScope } from "../state/ObservableScope";
import { constant } from "../state/Behavior";
import { BackgroundEffectsProvider } from "../tracks/BackgroundEffectsContext";
import { type BackgroundEffects } from "../state/BackgroundEffects";
import { useStaticViewModel } from "../state/ViewModel";
import { type DeveloperSettingsSnapshot } from "./DeveloperSettingsTab";

const mediaDevices = new MediaDevices(globalScope, {
  controlledAudioDevices: false,
});
const backgroundEffects: BackgroundEffects = {
  state$: constant({ supported: true, processor: undefined }),
};
const client = {
  getUserId: () => "@user:example.org",
  getUser: () => null,
} as unknown as MatrixClient;

/** The Video tab, as a call or the lobby opens the settings. */
function VideoTabStoryWrapper({
  inCall,
  enabled,
  setEnabled,
}: {
  /** Whether the settings were opened from a call, rather than the lobby. */
  inCall: boolean;
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}): ReactNode {
  const snapshot = useMemo<DeveloperSettingsSnapshot>(
    () => ({ keyRotation: null, lowBandwidthMode: { enabled, setEnabled } }),
    [enabled, setEnabled],
  );
  const developerSettingsVm = useStaticViewModel(snapshot);
  return (
    <MediaDevicesContext value={mediaDevices}>
      <BackgroundEffectsProvider effects={backgroundEffects}>
        <SettingsModal
          open
          onDismiss={fn()}
          tab="video"
          onTabChange={fn()}
          client={client}
          developerSettingsVm={inCall ? developerSettingsVm : undefined}
        />
      </BackgroundEffectsProvider>
    </MediaDevicesContext>
  );
}

const meta = {
  title: "settings/SettingsModal/Video tab",
  component: VideoTabStoryWrapper,
  args: { inCall: true, enabled: false, setEnabled: fn() },
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof VideoTabStoryWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

const lowBandwidthSwitch = (canvasElement: HTMLElement): HTMLElement =>
  within(canvasElement.ownerDocument.body).getByRole("checkbox", {
    name: "Low bandwidth mode",
  });

export const InCallLowBandwidthModeOff: Story = {
  play: async ({ args, canvasElement }) => {
    const toggle = lowBandwidthSwitch(canvasElement);
    await expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    await expect(args.setEnabled).toHaveBeenCalledWith(true);
  },
};

export const InCallLowBandwidthModeOn: Story = {
  args: { enabled: true },
  play: async ({ args, canvasElement }) => {
    const toggle = lowBandwidthSwitch(canvasElement);
    await expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    await expect(args.setEnabled).toHaveBeenCalledWith(false);
  },
};

export const InCallMobile: Story = {
  globals: { viewport: { value: "mobile2" } },
  play: async ({ canvasElement }) => {
    await expect(lowBandwidthSwitch(canvasElement)).toBeInTheDocument();
  },
};

export const Lobby: Story = {
  args: { inCall: false },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement.ownerDocument.body).queryByRole("checkbox", {
        name: "Low bandwidth mode",
      }),
    ).toBeNull();
  },
};
