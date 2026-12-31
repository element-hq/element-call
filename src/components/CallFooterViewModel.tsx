/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type LocalVideoMediaTrack } from "@element-hq/matrixrtc-sdk";
import { combineLatest, map, of, switchMap, type Observable } from "rxjs";

import { platform } from "../Platform";
import { debugTileLayout as debugTileLayoutSetting } from "../settings";
import { type BackgroundEffectsState } from "../state/BackgroundEffects";
import { type Behavior, constant } from "../state/Behavior";
import { type CallViewModel } from "../state/CallViewModel/CallViewModel";
import { type MediaDevices } from "../state/MediaDevices";
import { type MuteStates } from "../state/MuteStates";
import type { ObservableScope } from "../state/ObservableScope";
import { createStaticViewModel, type ViewModel } from "../state/ViewModel";
import { HeaderStyle } from "../UrlParams";
import { type FooterSnapshot } from "./CallFooter";
import {
  createAudioMenuViewModel,
  createCameraMenuViewModel,
} from "./MediaMenuViewModel";

/**
 * Creates the ViewModel for the CallFooter.
 *
 * @param scope - ObservableScope that bounds the lifetime of derived behaviors.
 * @param callModel - The root CallViewModel; provides layout, grid mode, reactions, etc.
 *   Its Low bandwidth mode makes the camera and screen sharing unavailable.
 * @param muteStates - Audio and video mute state + toggles.
 * @param mediaDevices - Available and selected input devices.
 * @param backgroundEffectsState$ - The background pipeline's state: whether
 *   effects run here, and the wait for the first.
 * @param reactionIdentifier - The local user's reaction identifier string, or
 *   undefined when reactions are not supported (hides the reaction button).
 * @param options - `showControls`: whether the call controls should be shown.
 *   `header`: the style of header, which decides whether to show the logo.
 */
export function createCallFooterViewModel(
  scope: ObservableScope,
  callModel: CallViewModel,
  muteStates: MuteStates,
  mediaDevices: MediaDevices,
  backgroundEffectsState$: Observable<BackgroundEffectsState>,
  reactionIdentifier: string | undefined,
  options: { showControls: boolean; header: HeaderStyle },
): ViewModel<FooterSnapshot> {
  const { showControls, header: headerStyle } = options;
  const showLogo = headerStyle === HeaderStyle.Standard;

  const isPip$ = scope.behavior(
    callModel.layout$.pipe(map((l) => l.type === "pip")),
  );
  const disableDeviceSwitcher$ = scope.behavior(
    isPip$.pipe(map((isPip) => isPip || platform !== "desktop")),
  );
  const showModals$ =
    showControls && headerStyle !== HeaderStyle.AppBar
      ? callModel.showModals$
      : constant(false);
  return {
    audioMenuVm$: constant(
      createAudioMenuViewModel(
        scope,
        muteStates,
        mediaDevices,
        disableDeviceSwitcher$,
      ),
    ),
    cameraMenuVm$: constant(
      createCameraMenuViewModel(
        scope,
        muteStates,
        mediaDevices,
        disableDeviceSwitcher$,
        backgroundEffectsState$,
        callModel.camera$,
        callModel.lowBandwidth$,
      ),
    ),
    // candidat to move into the FooterViewModel
    showFooter$: callModel.showFooter$,
    hideControls$: constant(!showControls),
    showModals$: callModel.showModals$,
    asOverlay$: callModel.edgeToEdge$,
    toastStyle$: scope.behavior(
      callModel.layout$.pipe(
        map((layout) => (layout.type === "pip" ? "inline" : "overlay")),
      ),
    ),
    buttonSize$: constant(platform === "desktop" ? "md" : "lg"),
    buttonsBackground$: scope.behavior(
      isPip$.pipe(map((isPip) => (isPip ? "transparent" : "solid"))),
    ),

    showFeedbackModal$: scope.behavior(
      showModals$.pipe(
        map((show) => (show ? callModel.feedbackModal?.show : undefined)),
      ),
    ),
    showRageshakeModal$: scope.behavior(
      showModals$.pipe(
        map((show) => (show ? callModel.rageshakeModal.show : undefined)),
      ),
    ),
    showAudioControlsModal$: scope.behavior(
      combineLatest(
        [showModals$, disableDeviceSwitcher$],
        (show, disableDeviceSwitcher) =>
          show && disableDeviceSwitcher
            ? callModel.audioControlsModal.show
            : undefined,
      ),
    ),
    showVideoControlsModal$: scope.behavior(
      combineLatest(
        [showModals$, disableDeviceSwitcher$],
        (show, disableDeviceSwitcher) =>
          show && disableDeviceSwitcher
            ? callModel.videoControlsModal.show
            : undefined,
      ),
    ),
    showPreferencesModal$: scope.behavior(
      showModals$.pipe(
        map((show) => (show ? callModel.preferencesModal.show : undefined)),
      ),
    ),
    showDeveloperToolsModal$: scope.behavior(
      showModals$.pipe(
        switchMap((show) =>
          show
            ? callModel.developerToolsModal$.pipe(map((modal) => modal?.show))
            : of(undefined),
        ),
      ),
    ),

    showLogo$: scope.behavior(isPip$.pipe(map((isPip) => showLogo && !isPip))),

    layoutSwitchVm$: callModel.layoutSwitchVm$,

    sharingScreen$: callModel.sharingScreen$,
    toggleScreenSharing$: constant(callModel.toggleScreenSharing),
    screenSharingUnavailable$: callModel.screenSharingUnavailable$,

    audioOutputSwitcher$: callModel.audioOutputSwitcher$,

    hangup$: constant(callModel.hangup),

    reactionIdentifier$: constant(reactionIdentifier),
    reactionData$: constant(
      reactionIdentifier !== undefined
        ? {
            handsRaised$: callModel.handsRaised$,
            reactions$: callModel.reactions$,
          }
        : undefined,
    ),
    reactionsUnavailable$: callModel.reactionsUnavailable$,

    lowBandwidthMode$: scope.behavior(
      showModals$.pipe(
        switchMap((show) =>
          show
            ? callModel.lowBandwidth$.pipe(
                map((enabled) => ({
                  enabled,
                  setEnabled: callModel.setLowBandwidth,
                })),
              )
            : of(undefined),
        ),
      ),
    ),

    // Picture-in-picture has no room for the toasts; they come back with the
    // full call view
    lowBandwidthIndicatorVm$: scope.behavior(
      isPip$.pipe(
        switchMap((isPip) =>
          isPip ? of(undefined) : callModel.lowBandwidthIndicatorVm$,
        ),
      ),
    ),
    poorConnectionHintVm$: scope.behavior(
      isPip$.pipe(
        switchMap((isPip) =>
          isPip ? of(undefined) : callModel.poorConnectionHintVm$,
        ),
      ),
    ),
    serviceInterruptionsVm$: scope.behavior(
      isPip$.pipe(
        switchMap((isPip) =>
          isPip ? of(undefined) : callModel.serviceInterruptionsVm$,
        ),
      ),
    ),

    debugTileLayout$: debugTileLayoutSetting.value$,
    tileStoreGeneration$: callModel.tileStoreGeneration$,
  };
}

/**
 * Creates a simplified ViewModel for the CallFooter used in the lobby
 * (pre-call) screen. Unlike createCallFooterViewModel, this does not require
 * a CallViewModel — it only needs mute states, device lists, and callbacks.
 *
 * @param scope - ObservableScope that bounds the lifetime of derived behaviors.
 * @param muteStates - Audio and video mute state + toggles.
 * @param mediaDevices - Available and selected input devices.
 * @param backgroundEffectsState$ - The background pipeline's state: whether
 *   effects run here, and the wait for the first.
 * @param camera$ - The lobby's camera, for the camera menu's preview.
 * @param openSettings - Callback to open the settings modal, or undefined.
 * @param hangup - Callback to leave/cancel, or undefined (hides the button).
 * @param showLogo - Whether to show the Element Call logo.
 */
export function createLobbyFooterViewModel(
  scope: ObservableScope,
  muteStates: MuteStates,
  mediaDevices: MediaDevices,
  backgroundEffectsState$: Observable<BackgroundEffectsState>,
  camera$: Behavior<LocalVideoMediaTrack | null>,
  showRageshakeModal: () => void,
  showAudioControlsModal: () => void,
  showVideoControlsModal: () => void,
  showPreferencesModal: () => void,
  showDeveloperToolsModal: (() => void) | undefined,
  hangup: (() => void) | undefined,
  showLogo: boolean,
): ViewModel<FooterSnapshot> {
  const disableDeviceSwitcher = platform !== "desktop";
  return createStaticViewModel({
    // we can safly skip any props that we do not need.
    // The view model will then have less keys.
    // But as soon as we call `useViewModel` and convert back to a snapshot the missing props will
    // be correcty matching the snapshot type.
    showLogo,
    hideControls: false,
    asOverlay: false,
    showModals: true,
    toastStyle: "overlay",
    buttonSize: platform === "desktop" ? "md" : "lg",
    buttonsBackground: "solid",
    showFeedbackModal: undefined,
    showRageshakeModal,
    showAudioControlsModal: disableDeviceSwitcher
      ? showAudioControlsModal
      : undefined,
    showVideoControlsModal: disableDeviceSwitcher
      ? showVideoControlsModal
      : undefined,
    showPreferencesModal,
    showDeveloperToolsModal,
    hangup,
    debugTileLayout: false,
    showFooter: true,
    toggleScreenSharing: undefined,
    screenShareUnavailable: false,
    layoutSwitchVm: undefined,
    sharingScreen: false,
    screenSharingUnavailable: undefined,
    audioOutputSwitcher: undefined,
    reactionIdentifier: undefined,
    reactionData: undefined,
    reactionsUnavailable: false,
    lowBandwidthMode: undefined,
    tileStoreGeneration: undefined,
    audioMenuVm: createAudioMenuViewModel(
      scope,
      muteStates,
      mediaDevices,
      constant(disableDeviceSwitcher),
    ),
    cameraMenuVm: createCameraMenuViewModel(
      scope,
      muteStates,
      mediaDevices,
      constant(disableDeviceSwitcher),
      backgroundEffectsState$,
      camera$,
      constant(false),
    ),
    lowBandwidthIndicatorVm: undefined,
    poorConnectionHintVm: undefined,
    serviceInterruptionsVm: undefined,
  });
}
