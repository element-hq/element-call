/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { Link } from "@vector-im/compound-web";
import { type JSX, type ReactNode } from "react";
import { BehaviorSubject } from "rxjs";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { expectExplainsUnavailable } from "../button/expectExplainsUnavailable";
import { MediaDevicesContext } from "../MediaDevicesContext";
import { ReactionsSenderContext } from "../reactions/useReactionsSender";
import inCallViewStyles from "../room/InCallView.module.css";
import { constant } from "../state/Behavior";
import { type LayoutMode } from "../state/LayoutSwitchViewModel";
import { MediaDevices } from "../state/MediaDevices";
import { globalScope } from "../state/ObservableScope";
import { useStaticViewModel } from "../state/ViewModel";
import { CallFooter, type FooterSnapshot } from "./CallFooter";
import styles from "./CallFooter.module.css";
import { type MediaMenuSnapshot } from "./MediaMenuViewModel";

// consts for tests
const reactionIdentifier = "@user:example.com:DEVICE";
const reactionData = {
  handsRaised$: new BehaviorSubject({}),
  reactions$: new BehaviorSubject({}),
};

const mediaDevices = new MediaDevices(globalScope, {
  controlledAudioDevices: false,
});

function menu(
  kind: "audio" | "video",
  withDevices: boolean,
  lowBandwidthMode: boolean,
  permissionDenied: boolean,
  openPermissionSettings: (() => void) | undefined,
): MediaMenuSnapshot {
  const device = kind === "audio" ? "Microphone" : "Camera";
  const heldOff = kind === "video" && lowBandwidthMode;
  return {
    enabled: !heldOff && !permissionDenied,
    busy: false,
    toggle: fn(),
    unavailableReason: permissionDenied
      ? "permissionDenied"
      : heldOff
        ? "lowBandwidthMode"
        : undefined,
    openPermissionSettings,
    options: withDevices
      ? [
          { id: "1", label: { type: "name", name: `${device} 1` } },
          { id: "2", label: { type: "name", name: `${device} 2` } },
        ]
      : [],
    selected: "1",
    select: fn(),
    outputOptions:
      withDevices && kind === "audio"
        ? [
            {
              id: "default",
              label: { type: "default", name: "Built-in Output" },
            },
          ]
        : [],
    selectedOutput: "default",
    selectOutput: fn(),
    backgroundEffect: "none",
    backgroundEffects:
      kind === "video"
        ? [
            { id: "none", kind: "none" },
            { id: "blur", kind: "blur" },
          ]
        : [],
    backgroundEffectNotice: undefined,
    backgroundEffectSettling: false,
    backgroundImageRefusal: undefined,
    selectBackgroundEffect: fn(),
    addBackgroundImage: undefined,
    removeBackgroundEffect: undefined,
    cameraTrack: null,
  };
}

/**
 * A wrapper component that is used for:
 *  - exposing the snapshot via props so the storybook documents the snapshot properties (basically unpack them form the vm)
 *  - constructing the layout switch and the menus' view models; the menus'
 *    own states are in the MediaMenuButton stories
 *  - Add additional react context
 * The paraeters are all params from the FooterSnapshot,
 * the Snapshot of the vm, the wrapper will create a mocked vm from it and pass it to the CallFooter.
 * `children` is used for the "Back to Recents" button in the lobby stories, but can be used for anything really.
 * @returns A component that renders the CallFooter based on primitive snapshot params (not a view model). Which is what we want for storybook.
 */
function CallFooterStoryWrapper({
  children,
  layout,
  setLayout,
  withDevices,
  permissionDenied,
  openPermissionSettings,
  ...vmSnapshot
}: Omit<FooterSnapshot, "layoutSwitchVm" | "audioMenuVm" | "cameraMenuVm"> & {
  children?: false | JSX.Element | JSX.Element[] | undefined;
  layout: LayoutMode | undefined;
  setLayout: (value: LayoutMode) => void;
  /** Whether the menus have devices to pick, or are plain mute buttons. */
  withDevices: boolean;
  /** Whether the app may not use the microphone and the camera. */
  permissionDenied: boolean;
  /** The menus' way to where the user can allow them. */
  openPermissionSettings: (() => void) | undefined;
}): ReactNode {
  const audioMenuVm = useStaticViewModel(
    menu("audio", withDevices, false, permissionDenied, openPermissionSettings),
  );
  const cameraMenuVm = useStaticViewModel(
    menu(
      "video",
      withDevices,
      vmSnapshot.screenSharingUnavailable?.reason === "low_bandwidth_mode",
      permissionDenied,
      openPermissionSettings,
    ),
  );
  const vm = useStaticViewModel({
    ...vmSnapshot,
    layoutSwitchVm: layout && { layout$: constant(layout), setLayout },
    audioMenuVm,
    cameraMenuVm,
  });
  return (
    <MediaDevicesContext value={mediaDevices}>
      {/* At the bottom of the page as in a call, so the toasts rising out of
      the footer have the space above */}
      <div
        className={inCallViewStyles.inRoom}
        style={{
          blockSize: "100vh",
          justifyContent: "end",
          paddingBlockEnd: "var(--cpd-space-2x)",
          boxSizing: "border-box",
        }}
      >
        <ReactionsSenderContext
          value={{
            supportsReactions: false,
            toggleRaisedHand: async () => Promise.resolve(),
            sendReaction: async () => Promise.resolve(),
          }}
        >
          <CallFooter vm={vm}>{children}</CallFooter>
        </ReactionsSenderContext>
      </div>
    </MediaDevicesContext>
  );
}

const fnArgType = {
  control: { type: "select" as const },
  options: ["MockedCallback", "undefined"],
  mapping: { MockedCallback: fn(), undefined: undefined },
};

const meta = {
  component: CallFooterStoryWrapper,
  argTypes: {
    layout: {
      control: "radio",
      options: ["grid", "spotlight"] satisfies LayoutMode[],
    },
    audioOutputSwitcher: {
      control: "select",
      options: ["NoOutputCallback", "speaker", "earpiece"],
      table: { defaultValue: { summary: "NoOutputCallback" } },
      mapping: {
        NoOutputCallback: undefined,
        // This is inverersed (speaker<->earpice) because the switcher object stores the target output, not the current one.
        speaker: { targetOutput: "earpiece", switch: fn() },
        earpiece: { targetOutput: "speaker", switch: fn() },
      },
    },
    toggleScreenSharing: fnArgType,
    openPermissionSettings: fnArgType,
    showFeedbackModal: fnArgType,
    showRageshakeModal: fnArgType,
    showPreferencesModal: fnArgType,
    showDeveloperToolsModal: fnArgType,
    hangup: fnArgType,
  },
  // Each story fills its page, so the docs show them in frames of their own
  parameters: { docs: { story: { inline: false, height: "400px" } } },
} satisfies Meta<typeof CallFooterStoryWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    showLogo: false,
    layout: "grid",
    setLayout: fn(),
    withDevices: false,
    permissionDenied: false,
    openPermissionSettings: undefined,
    showFeedbackModal: fn(),
    showRageshakeModal: fn(),
    showAudioControlsModal: undefined,
    showVideoControlsModal: undefined,
    showPreferencesModal: fn(),
    showDeveloperToolsModal: fn(),
    toggleScreenSharing: fn(),
    hangup: fn(),
    toastStyle: "overlay",
    buttonSize: "md",
    buttonsBackground: "solid",
    showFooter: true,
    hideControls: false,
    asOverlay: false,
    showModals: true,
    sharingScreen: false,
    screenSharingUnavailable: undefined,
    audioOutputSwitcher: undefined,
    reactionIdentifier: undefined,
    reactionData: undefined,
    reactionsUnavailable: false,
    lowBandwidthMode: { enabled: false, setEnabled: fn() },
    lowBandwidthIndicatorVm: undefined,
    poorConnectionHintVm: undefined,
    serviceInterruptionsVm: undefined,
    debugTileLayout: false,
    tileStoreGeneration: undefined,
  },
  parameters: {
    layout: "fullscreen",
  },
};

export const StaysWhileAMenuIsOpen: Story = {
  ...Default,
  args: {
    ...Default.args,
    withDevices: true,
    // In a short window the footer overlays the call and hides itself.
    asOverlay: true,
    showFooter: true,
  },
  play: async ({ canvasElement }): Promise<void> => {
    const footer = canvasElement.querySelector<HTMLElement>(
      '[data-testid="footer-container"]',
    )!;
    // Open microphone menu once footer becomes interactive
    await waitFor(async () =>
      userEvent.click(
        within(canvasElement).getByRole("button", { name: "Microphone" }),
      ),
    );
    await expect(document.body.querySelector('[role="menu"]')).not.toBeNull();

    // The call hides the footer with this class.
    footer.classList.add(styles.hidden);

    // Read after the 0.15s fade, not mid-transition.
    await new Promise((settled) => setTimeout(settled, 400));
    await expect(getComputedStyle(footer).opacity).toBe("1");
  },
};

export const WithLogo: Story = {
  ...Default,
  args: {
    ...Default.args,
    showLogo: true,
  },
};

/** Switching to grid, and the footer's own buttons, act. */
export const SpotlightMode: Story = {
  ...Default,
  args: {
    ...Default.args,
    layout: "spotlight",
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement.parentElement!);
    await userEvent.click(canvas.getByRole("button", { name: "Adjust view" }));
    await userEvent.click(canvas.getByRole("menuitemradio", { name: "Grid" }));
    await expect(args.setLayout).toHaveBeenCalledWith("grid");
    await userEvent.click(canvas.getByRole("switch", { name: "Share screen" }));
    await expect(args.toggleScreenSharing).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "End call" }));
    await expect(args.hangup).toHaveBeenCalled();
  },
};

export const WithAudioOutputSpeaker: Story = {
  ...Default,
  args: {
    ...Default.args,
    audioOutputSwitcher: { targetOutput: "earpiece", switch: fn() },
  },
};

export const WithAudioOutputEarpiece: Story = {
  ...Default,
  args: {
    ...Default.args,
    audioOutputSwitcher: { targetOutput: "speaker", switch: fn() },
  },
};
export const WithReactions: Story = {
  ...Default,
  args: {
    ...Default.args,
    reactionIdentifier,
    reactionData,
  },
};
export const Pip: Story = {
  ...Default,
  args: {
    ...Default.args,
    layout: undefined,
    toastStyle: "inline",
    buttonsBackground: "transparent",
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole("button", { name: "Adjust view" }),
    ).not.toBeInTheDocument();
  },
};
export const NoControlsWithLogo: Story = {
  ...Default,
  args: {
    ...Default.args,
    hideControls: true,
    showLogo: true,
  },
};

export const DebugData: Story = {
  ...Default,
  args: {
    ...Default.args,
    debugTileLayout: true,
    tileStoreGeneration: 74,
  },
};

export const MobileLayout: Story = {
  ...Default,
  args: {
    ...Default.args,
    showLogo: false,
    buttonSize: "lg",

    audioOutputSwitcher: { targetOutput: "speaker", switch: fn() },
  },
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
  parameters: {
    ...Default.parameters,
  },
};

export const Lobby: Story = {
  ...Default,
  args: {
    ...Default.args,
    showLogo: false,
    showFeedbackModal: undefined,
    showRageshakeModal: () => {},
    showPreferencesModal: () => {},
    showDeveloperToolsModal: undefined,
    layout: undefined,
    toggleScreenSharing: undefined,
    lowBandwidthMode: undefined,
  },
  parameters: {
    ...Default.parameters,
  },
};

export const LobbyRecentButtonMobile: Story = {
  ...Default,
  args: {
    ...Default.args,
    children: <Link>Back To Recents</Link>,
    showLogo: false,
    buttonSize: "lg",
    layout: undefined,
    toggleScreenSharing: undefined,
  },
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
  parameters: {
    ...Default.parameters,
  },
};

const screenShareExplanation =
  "You can't share your screen while low bandwidth mode is on. To turn it off, select Cancel.";

/** The camera and screen share both held, each saying why. */
export const LowBandwidthMode: Story = {
  ...Default,
  args: {
    ...Default.args,
    screenSharingUnavailable: { reason: "low_bandwidth_mode" },
    lowBandwidthMode: { enabled: true, setEnabled: fn() },
    lowBandwidthIndicatorVm: { cancel: fn() },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("switch", { name: "Start video" }),
    ).toHaveAttribute("aria-disabled", "true");
    await expectExplainsUnavailable(
      canvas.getByRole("switch", { name: "Share screen" }),
      screenShareExplanation,
      args.toggleScreenSharing!,
    );
  },
};

export const LowBandwidthModeMobile: Story = {
  ...LowBandwidthMode,
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
  play: async ({ args, canvasElement }) => {
    await expectExplainsUnavailable(
      within(canvasElement).getByRole("switch", { name: "Share screen" }),
      screenShareExplanation,
      args.toggleScreenSharing!,
      { touch: true },
    );
  },
};

/** Where no share can be started there is no button, and nothing to explain. */
export const LowBandwidthModeWithoutScreenSharing: Story = {
  ...LowBandwidthMode,
  args: {
    ...LowBandwidthMode.args,
    toggleScreenSharing: undefined,
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole("switch", { name: "Share screen" }),
    ).toBeNull();
  },
};

/** Neither device allowed: both buttons badged, each saying why when pressed. */
export const NoPermission: Story = {
  ...Default,
  args: {
    ...Default.args,
    withDevices: true,
    permissionDenied: true,
    openPermissionSettings: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("button", { name: "Unmute microphone" }),
    ).toHaveAccessibleDescription("No permission");
    await userEvent.click(canvas.getByRole("button", { name: "Start video" }));
    const dialog = await within(document.body).findByRole("dialog", {
      name: "No permission",
    });
    await expect(dialog).toHaveTextContent(
      "You need to give the app permission to access the camera.",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Update settings" }),
    );
    await expect(args.openPermissionSettings).toHaveBeenCalled();
  },
};

export const NoPermissionMobile: Story = {
  ...NoPermission,
  args: {
    ...NoPermission.args,
    buttonSize: "lg",
  },
  globals: {
    viewport: { value: "mobile2", isRotated: false },
  },
};

const toasts = {
  lowBandwidthMode: { enabled: true, setEnabled: fn() },
  screenSharingUnavailable: { reason: "low_bandwidth_mode" as const },
  lowBandwidthIndicatorVm: { cancel: fn() },
  poorConnectionHintVm: {
    panelOpen$: new BehaviorSubject(false),
    setPanelOpen: fn(),
    turnOnLowBandwidth: fn(),
  },
};

/** The toasts sit above the buttons while the footer shows. */
export const ToastsAboveTheButtons: Story = {
  ...Default,
  args: { ...Default.args, ...toasts, asOverlay: true, showFooter: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const buttonsTop = canvas
      .getByRole("button", { name: "End call" })
      .getBoundingClientRect().top;
    for (const toast of [
      canvas.getByTestId("low-bandwidth-indicator"),
      canvas.getByTestId("poor-connection-hint"),
    ]) {
      await expect(toast).toBeVisible();
      await expect(toast.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        buttonsTop,
      );
    }
  },
};

/** When the overlaid footer hides, the toasts stay, taking the buttons' place. */
export const ToastsWhileTheFooterIsHidden: Story = {
  ...Default,
  args: { ...Default.args, ...toasts, asOverlay: true, showFooter: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const indicator = canvas.getByTestId("low-bandwidth-indicator");
    await expect(indicator).toBeVisible();
    await expect(canvas.getByTestId("poor-connection-hint")).toBeVisible();
    const endCall = canvas.getByRole("button", { name: "End call" });
    // Read after the buttons' fade
    await new Promise((settled) => setTimeout(settled, 400));
    await expect(getComputedStyle(endCall.parentElement!).opacity).toBe("0");
    // In the buttons' row, rather than above it
    await expect(indicator.getBoundingClientRect().bottom).toBeGreaterThan(
      endCall.getBoundingClientRect().top,
    );
  },
};

/** In picture-in-picture the toasts are plain lines above the buttons. */
export const ToastsInPictureInPicture: Story = {
  ...Pip,
  args: { ...Pip.args, ...toasts },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("button", {
        name: "Cancel Low bandwidth mode",
      }),
    ).toBeVisible();
  },
};

/** Opens the service interruptions toast and reads what its panel lists. */
async function servicesListed(canvasElement: HTMLElement): Promise<string[]> {
  await userEvent.click(
    within(canvasElement).getByRole("button", {
      name: "Service interruptions More info",
    }),
  );
  const panel = await within(document.body).findByRole("dialog", {
    name: "Service interruptions",
  });
  return within(panel)
    .getAllByRole("listitem")
    .map((item) => item.textContent ?? "");
}

/**
 * The homeserver is out of reach, our media is not: reactions wait for it and
 * the toast says what else is affected, while screen sharing carries on.
 */
export const HomeserverOutOfReach: Story = {
  ...Default,
  args: {
    ...Default.args,
    reactionIdentifier,
    reactionData,
    reactionsUnavailable: true,
    serviceInterruptionsVm: {
      unavailable$: constant([
        { name: "encryption-keys" },
        { name: "reactions" },
        { name: "local-media", severity: "warn" },
      ]),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const reactions = canvas.getByRole("button", { name: "Reactions" });
    await expect(reactions).toHaveAttribute("aria-disabled", "true");
    await expect(reactions).toHaveAccessibleDescription(
      "Emoji reactions unavailable",
    );
    // Pressed, it says why rather than open the reactions menu
    await userEvent.click(reactions);
    await expect(
      await within(document.body).findByRole("tooltip"),
    ).toHaveTextContent("Emoji reactions unavailable");
    await expect(reactions).toHaveAttribute("aria-expanded", "false");

    await expect(
      canvas.getByRole("switch", { name: "Share screen" }),
    ).not.toHaveAttribute("aria-disabled", "true");
    await expect(await servicesListed(canvasElement)).toEqual([
      "Encryption keys",
      "Emoji reactions",
      "Your audio and video",
    ]);
  },
};

/**
 * Our media server is out of reach: screen sharing waits for it and the toast
 * says what else is affected, while reactions carry on.
 */
export const MediaServerOutOfReach: Story = {
  ...Default,
  args: {
    ...Default.args,
    reactionIdentifier,
    reactionData,
    screenSharingUnavailable: { reason: "service_interruption" },
    serviceInterruptionsVm: {
      unavailable$: constant([
        { name: "screen-sharing" },
        { name: "local-media", severity: "critical" },
      ]),
    },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expectExplainsUnavailable(
      canvas.getByRole("switch", { name: "Share screen" }),
      "Screen sharing unavailable",
      args.toggleScreenSharing!,
    );
    await expect(
      canvas.getByRole("button", { name: "Reactions" }),
    ).not.toHaveAttribute("aria-disabled", "true");
    await expect(await servicesListed(canvasElement)).toEqual([
      "Screen sharing",
      "Your audio and video",
    ]);
  },
};
