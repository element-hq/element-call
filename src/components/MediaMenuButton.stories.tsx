/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { type JSX, type ReactNode } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { expectExplainsUnavailable } from "../button/expectExplainsUnavailable";
import { MediaDevicesContext } from "../MediaDevicesContext";
import { MediaDevices } from "../state/MediaDevices";
import { globalScope } from "../state/ObservableScope";
import { useStaticViewModel } from "../state/ViewModel";
import { MediaMenuButton } from "./MediaMenuButton";
import { type MediaMenuSnapshot } from "./MediaMenuViewModel";

const mediaDevices = new MediaDevices(globalScope, {
  controlledAudioDevices: false,
});

/** Builds the view model from the story's args, so each field is a control. */
function MediaMenuButtonStoryWrapper({
  kind,
  ...snapshot
}: MediaMenuSnapshot & { kind: "audio" | "video" }): ReactNode {
  const vm = useStaticViewModel(snapshot);
  return <MediaMenuButton kind={kind} vm={vm} size="md" />;
}

const meta = {
  component: MediaMenuButtonStoryWrapper,
  decorators: [
    (Story): JSX.Element => (
      <MediaDevicesContext value={mediaDevices}>
        <Story />
      </MediaDevicesContext>
    ),
  ],
} satisfies Meta<typeof MediaMenuButtonStoryWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

const empty = {
  unavailableReason: undefined,
  openPermissionSettings: undefined,
  askAgain: undefined,
  outputOptions: [],
  selectedOutput: undefined,
  selectOutput: undefined,
  backgroundEffect: undefined,
  backgroundEffects: [],
  backgroundEffectNotice: undefined,
  backgroundEffectSettling: false,
  backgroundImageRefusal: undefined,
  selectBackgroundEffect: undefined,
  addBackgroundImage: undefined,
  removeBackgroundEffect: undefined,
  cameraTrack: null,
} satisfies Partial<MediaMenuSnapshot>;

export const Microphone: Story = {
  args: {
    ...empty,
    kind: "audio",
    enabled: true,
    busy: false,
    toggle: fn(),
    options: [
      { id: "mic1", label: { type: "name", name: "Microphone 1" } },
      { id: "mic2", label: { type: "name", name: "Microphone 2" } },
    ],
    selected: "mic1",
    select: fn(),
    outputOptions: [
      { id: "default", label: { type: "default", name: "Built-in Output" } },
    ],
    selectedOutput: "default",
    selectOutput: fn(),
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("switch", { name: "Mute microphone" }),
    );
    await expect(args.toggle).toHaveBeenCalled();
  },
};

export const Camera: Story = {
  args: {
    ...empty,
    kind: "video",
    enabled: true,
    busy: false,
    toggle: fn(),
    options: [{ id: "cam1", label: { type: "name", name: "Camera 1" } }],
    selected: "cam1",
    select: fn(),
    backgroundEffect: "none",
    backgroundEffects: [
      { id: "none", kind: "none" },
      { id: "blur", kind: "blur" },
    ],
    selectBackgroundEffect: fn(),
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("switch", { name: "Stop video" }),
    );
    await expect(args.toggle).toHaveBeenCalled();
  },
};

export const CameraBusy: Story = {
  args: { ...Camera.args, busy: true },
};

const lowBandwidthExplanation =
  "You can't turn on your camera while low bandwidth mode is on. To turn it off, select Cancel.";

/** Held off, and saying why, with a menu beside it. */
export const CameraUnavailableInLowBandwidthMode: Story = {
  args: {
    ...Camera.args,
    enabled: false,
    // Undefined in a call; set here to show the button never calls it
    toggle: fn(),
    unavailableReason: "lowBandwidthMode",
  },
  play: async ({ args, canvasElement }) => {
    await expectExplainsUnavailable(
      within(canvasElement).getByRole("switch", { name: "Start video" }),
      lowBandwidthExplanation,
      args.toggle!,
    );
  },
};

/** Held off, and saying why, as a plain button. */
export const PlainCameraUnavailableInLowBandwidthMode: Story = {
  args: {
    ...CameraUnavailableInLowBandwidthMode.args,
    options: [],
  },
  play: CameraUnavailableInLowBandwidthMode.play,
};

/** A tap says why, where there is no hover to say it first. */
export const CameraUnavailableInLowBandwidthModeMobile: Story = {
  args: CameraUnavailableInLowBandwidthMode.args,
  globals: { viewport: { value: "mobile2", isRotated: false } },
  play: async ({ args, canvasElement }) => {
    await expectExplainsUnavailable(
      within(canvasElement).getByRole("switch", { name: "Start video" }),
      lowBandwidthExplanation,
      args.toggle!,
      { touch: true },
    );
  },
};

const cameraNoPermission =
  "You need to give the app permission to access the camera.";

/**
 * Checks that a device's switch the app may not use is off and inert, that
 * the button over it opens the "No permission" popover instead of turning the
 * device on, and that the popover's button takes the user to the settings.
 *
 * @param overlay - The button over the switch, which opens the popover.
 */
async function expectExplainsNoPermission(
  overlay: HTMLElement,
  description: string,
  toggle: () => unknown,
  openPermissionSettings: () => unknown,
): Promise<void> {
  const deviceSwitch = overlay.parentElement!.querySelector('[role="switch"]');
  await expect(deviceSwitch).toHaveAttribute("inert");
  await expect(deviceSwitch).toHaveAttribute("aria-checked", "false");
  await expect(overlay).toHaveAccessibleDescription("No permission");

  await userEvent.click(overlay);
  const dialog = await within(document.body).findByRole("dialog", {
    name: "No permission",
  });
  await expect(dialog).toHaveTextContent(description);
  await userEvent.click(
    within(dialog).getByRole("button", { name: "Update settings" }),
  );
  await expect(openPermissionSettings).toHaveBeenCalled();
  await expect(toggle).not.toHaveBeenCalled();

  await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  await waitFor(async () =>
    expect(within(document.body).queryByRole("dialog")).toBeNull(),
  );
}

/** Badged, and saying why instead of turning on, with the menu still beside it. */
export const CameraPermissionDenied: Story = {
  args: {
    ...Camera.args,
    enabled: false,
    // Undefined in a call; set here to show the button never calls it
    toggle: fn(),
    unavailableReason: "permissionDenied",
    openPermissionSettings: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expectExplainsNoPermission(
      canvas.getByRole("button", { name: "Start video" }),
      cameraNoPermission,
      args.toggle!,
      args.openPermissionSettings!,
    );
    await userEvent.click(canvas.getByRole("button", { name: "Camera" }));
    await expect(
      await within(document.body).findByRole("menu"),
    ).toBeInTheDocument();
  },
};

export const MicrophonePermissionDenied: Story = {
  args: {
    ...Microphone.args,
    enabled: false,
    toggle: fn(),
    unavailableReason: "permissionDenied",
    openPermissionSettings: fn(),
  },
  play: async ({ args, canvasElement }) => {
    await expectExplainsNoPermission(
      within(canvasElement).getByRole("button", { name: "Unmute microphone" }),
      "You need to give the app permission to access the microphone.",
      args.toggle!,
      args.openPermissionSettings!,
    );
  },
};

/** Badged, and saying why, as a plain button. */
export const PlainCameraPermissionDenied: Story = {
  args: {
    ...CameraPermissionDenied.args,
    options: [],
  },
  play: async ({ args, canvasElement }) => {
    await expectExplainsNoPermission(
      within(canvasElement).getByRole("button", { name: "Start video" }),
      cameraNoPermission,
      args.toggle!,
      args.openPermissionSettings!,
    );
  },
};

/** Refused where the browser can't say whether it is allowed since: offers to ask again. */
export const CameraPermissionDeniedTryAgain: Story = {
  args: {
    ...CameraPermissionDenied.args,
    openPermissionSettings: undefined,
    askAgain: fn(),
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Start video" }),
    );
    const dialog = await within(document.body).findByRole("dialog", {
      name: "No permission",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Try again" }),
    );
    await expect(args.askAgain).toHaveBeenCalled();
    await expect(args.toggle).not.toHaveBeenCalled();
  },
};

/** Opens the effects, for the stories that check what they say. */
async function openEffects(canvasElement: HTMLElement): Promise<HTMLElement> {
  await userEvent.click(
    within(canvasElement).getByRole("button", { name: "Camera" }),
  );
  return within(document.body).findByRole("group", {
    name: "Background effects",
  });
}

/** The view model says why; the view says it in words. */
export const CameraEffectsUnavailable: Story = {
  args: {
    ...Camera.args,
    selectBackgroundEffect: undefined,
    backgroundEffectNotice: "unavailable",
  },
  play: async ({ canvasElement }) => {
    const section = await openEffects(canvasElement);
    await expect(
      within(section).getByRole("group"),
    ).toHaveAccessibleDescription(
      "Background effects are not supported on this platform.",
    );
  },
};

export const CameraEffectsSlow: Story = {
  args: {
    ...Camera.args,
    backgroundEffectNotice: "slow",
  },
  play: async ({ canvasElement }) => {
    const section = await openEffects(canvasElement);
    await expect(
      within(section).getByRole("group"),
    ).toHaveAccessibleDescription(
      "Background effects run slowly on this platform, which may cause your video to stutter.",
    );
  },
};

export const CameraFileRefused: Story = {
  args: {
    ...Camera.args,
    addBackgroundImage: fn(),
    backgroundImageRefusal: { reason: "not-an-image", dismiss: fn() },
  },
  play: async ({ canvasElement }) => {
    await openEffects(canvasElement);
    await expect(
      await within(document.body).findByText(
        "That file is not a supported image",
      ),
    ).toBeInTheDocument();
  },
};

/** No devices to pick and none to mute: a plain, disabled mute button. */
export const WithoutDevices: Story = {
  args: {
    ...Camera.args,
    enabled: false,
    toggle: undefined,
    options: [],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole("button", { name: "Camera" }),
    ).not.toBeInTheDocument();
    await expect(canvas.getByTestId("incall_videomute")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
};
