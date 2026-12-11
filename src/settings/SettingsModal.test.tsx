/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type MatrixClient } from "matrix-js-sdk";
import { TooltipProvider } from "@vector-im/compound-web";

import { SettingsModal } from "./SettingsModal";
import { backgroundEffect } from "./settings";
import { MediaDevicesContext } from "../MediaDevicesContext";
import { type BackgroundEffectsState } from "../state/BackgroundEffects";
import { mockMediaDevices } from "../utils/test";
import { constant } from "../state/Behavior";
import { type MediaDevices } from "../state/MediaDevices";
import { type DeveloperSettingsSnapshot } from "./DeveloperSettingsTab";
import { createStaticViewModel, type ViewModel } from "../state/ViewModel";

vi.mock("../tracks/BackgroundEffectsContext", () => ({
  useBackgroundEffects: (): BackgroundEffectsState => ({
    supported: true,
    processor: undefined,
  }),
}));

// Behaviors, as the device menus read them.
const noDevices = {
  available$: constant(new Map()),
  selected$: constant(undefined),
  select: vi.fn(),
};

function renderVideoTab(
  developerSettingsVm?: ViewModel<DeveloperSettingsSnapshot>,
): void {
  render(
    <TooltipProvider>
      <MediaDevicesContext
        value={mockMediaDevices({
          requestDeviceNames: vi.fn(),
          audioInput: noDevices,
          audioOutput: noDevices,
          videoInput: noDevices,
        } as unknown as Partial<MediaDevices>)}
      >
        <SettingsModal
          open
          onDismiss={vi.fn()}
          tab="video"
          onTabChange={vi.fn()}
          client={
            {
              getUserId: () => "@user:example.org",
              getUser: () => null,
            } as unknown as MatrixClient
          }
          developerSettingsVm={developerSettingsVm}
        />
      </MediaDevicesContext>
    </TooltipProvider>,
  );
}

const blurControl = (): HTMLElement =>
  screen.getByRole("checkbox", { name: "Blur the background of the video" });

describe("SettingsModal", () => {
  afterEach(() => backgroundEffect.setValue("none"));

  it("blur control turns blur on and off", async () => {
    const user = userEvent.setup();
    renderVideoTab();
    expect(blurControl()).not.toBeChecked();

    await user.click(blurControl());
    expect(backgroundEffect.getValue()).toBe("blur");
    expect(blurControl()).toBeChecked();

    await user.click(blurControl());
    expect(backgroundEffect.getValue()).toBe("none");
    expect(blurControl()).not.toBeChecked();
  });

  it("blur control reflects and replaces an image background", async () => {
    const user = userEvent.setup();
    backgroundEffect.setValue("image:arc");
    renderVideoTab();
    expect(blurControl()).not.toBeChecked();

    await user.click(blurControl());
    expect(backgroundEffect.getValue()).toBe("blur");
  });

  it("has the Low bandwidth mode switch in a call", async () => {
    const user = userEvent.setup();
    const setEnabled = vi.fn();
    renderVideoTab(
      createStaticViewModel<DeveloperSettingsSnapshot>({
        keyRotation: null,
        lowBandwidthMode: { enabled: false, setEnabled },
      }),
    );

    const toggle = screen.getByRole("checkbox", { name: "Low bandwidth mode" });
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAccessibleDescription(
      "Turn off cameras and lower screen-share quality to save data. Lasts until the call ends.",
    );
    await user.click(toggle);
    expect(setEnabled).toHaveBeenCalledWith(true);
  });

  it("has no Low bandwidth mode switch outside a call", () => {
    renderVideoTab();
    expect(
      screen.queryByRole("checkbox", { name: "Low bandwidth mode" }),
    ).toBeNull();
  });
});
