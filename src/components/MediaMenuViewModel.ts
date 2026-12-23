/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type LocalVideoMediaTrack } from "@element-hq/matrixrtc-sdk";
import { supportsModernBackgroundProcessors } from "@livekit/track-processors";
import { supportsAudioOutputSelection } from "livekit-client";
import { logger } from "matrix-js-sdk/lib/logger";
import {
  BehaviorSubject,
  combineLatest,
  distinctUntilChanged,
  map,
  type Observable,
  of,
  switchMap,
} from "rxjs";

import { backgroundEffect as backgroundEffectSetting } from "../settings";
import { type BackgroundEffectsState } from "../state/BackgroundEffects";
import { type Behavior, constant } from "../state/Behavior";
import { type DevicePermission } from "../state/DevicePermissions";
import { type MediaDevices } from "../state/MediaDevices";
import { type MuteStates } from "../state/MuteStates";
import type { ObservableScope } from "../state/ObservableScope";
import { createStaticViewModel, type ViewModel } from "../state/ViewModel";
import {
  parseEffect,
  serializeEffect,
  shippedBackgrounds,
} from "../tracks/backgroundEffectCatalog";
import {
  type AddedBackground,
  addedBackgrounds,
  maxAddedBackgrounds,
  type UnusableReason,
  UnusableImage,
} from "../tracks/backgroundImages";
import { type BackgroundEffectGridItem } from "./BackgroundEffectGrid";
import { type MenuOptions } from "./MediaMuteAndSwitchButton";

export interface BackgroundImageRefusal {
  reason: UnusableReason | "not-kept";
  /** Done with it: once read, or once the menu showing it closes. */
  dismiss: () => void;
}

/**
 * A mute button with a menu to pick the device, shared by the microphone and
 * the camera. Fields that belong to the other device are left empty.
 */
export interface MediaMenuSnapshot {
  /** Whether the device is on. (muted/unmuted state) */
  enabled: boolean;
  busy: boolean;
  /** Turns the device on or off. Undefined while it can't be toggled. (disable interaction state) */
  toggle: (() => void) | undefined;
  /**
   * Why the device can't be turned on, told to the user:
   * - "lowBandwidthMode": the call holds the camera off. Camera only.
   * - "permissionDenied": the app may not use the device. Pressing the button
   *   says so and offers `openPermissionSettings` and `askAgain`.
   * - undefined: nothing holds it off.
   */
  unavailableReason: "lowBandwidthMode" | "permissionDenied" | undefined;
  /** Takes the user to where they can allow the device. Undefined where there is no such place. */
  openPermissionSettings: (() => void) | undefined;
  /**
   * Turns the device on, asking for it again. Undefined unless the device was
   * refused and the browser can't say whether the user has allowed it since.
   */
  askAgain: (() => void) | undefined;
  options: MenuOptions[];
  selected: string | undefined;
  select: ((id: string) => void) | undefined;

  /** Output (speaker) devices. Microphone only. */
  outputOptions: MenuOptions[];
  selectedOutput: string | undefined;
  /** Undefined if the output device is not configurable. */
  selectOutput: ((id: string) => void) | undefined;

  /** The selected background effect, as its option id. Camera only. */
  backgroundEffect: string | undefined;
  /** Every effect on offer, in the order they are shown. */
  backgroundEffects: BackgroundEffectGridItem[];
  /** What the user is told about effects here, if anything. */
  backgroundEffectNotice: "unavailable" | "slow" | undefined;
  /** Whether the first effect chosen is still being prepared. */
  backgroundEffectSettling: boolean;
  /** Why the last file offered couldn't be kept, if it couldn't. */
  backgroundImageRefusal: BackgroundImageRefusal | undefined;
  /** Undefined where background effects can't be chosen. */
  selectBackgroundEffect: ((id: string) => void) | undefined;
  /** Undefined where no background can be added. */
  addBackgroundImage: ((file: File) => void) | undefined;
  /** Removes an added background by its option id, unless it is the selected one. */
  removeBackgroundEffect: ((id: string) => void) | undefined;
  /** The camera to preview, with the selected effect; null while it is off. */
  cameraTrack: LocalVideoMediaTrack | null;
}

export type MediaMenuViewModel = ViewModel<MediaMenuSnapshot>;

const noBackgroundEffects = {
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

function options$(
  disableSwitcher$: Behavior<boolean>,
  available$: Behavior<Map<string, MenuOptions["label"]>>,
): Observable<MenuOptions[]> {
  return disableSwitcher$.pipe(
    switchMap((disable) =>
      disable
        ? constant([] as MenuOptions[])
        : available$.pipe(
            map((available) =>
              [...available.entries()].map(([id, label]) => ({ id, label })),
            ),
          ),
    ),
  );
}

/**
 * The microphone's mute button and menu, with the speaker choice.
 *
 * @param mediaDevices - The devices to offer, and whether the app may use
 *   the microphone.
 * @param disableSwitcher$ - True to leave out the menu.
 */
export function createAudioMenuViewModel(
  scope: ObservableScope,
  muteStates: MuteStates,
  mediaDevices: MediaDevices,
  disableSwitcher$: Behavior<boolean>,
): MediaMenuViewModel {
  const { audio } = muteStates;
  return {
    ...createStaticViewModel({
      ...noBackgroundEffects,
      // TODO: A browser can't open its permission settings. A native host
      // (Element X) could, through the widget API: a possible follow-up.
      openPermissionSettings: undefined,
    }),
    unavailableReason$: scope.behavior(
      mediaDevices.permissions.microphone.denied$.pipe(
        map((denied) => (denied ? ("permissionDenied" as const) : undefined)),
      ),
    ),
    askAgain$: scope.behavior(
      askAgain$(mediaDevices.permissions.microphone, audio),
    ),
    enabled$: audio.enabled$,
    busy$: audio.syncing$,
    toggle$: scope.behavior(audio.toggle$.pipe(map((t) => t ?? undefined))),
    options$: scope.behavior(
      options$(disableSwitcher$, mediaDevices.audioInput.available$),
    ),
    selected$: scope.behavior(
      mediaDevices.audioInput.selected$.pipe(map((s) => s?.id)),
    ),
    select$: constant(mediaDevices.audioInput.select),
    outputOptions$: scope.behavior(
      options$(disableSwitcher$, mediaDevices.audioOutput.available$),
    ),
    selectedOutput$: scope.behavior(
      mediaDevices.audioOutput.selected$.pipe(map((s) => s?.id)),
    ),
    selectOutput$: constant(
      supportsAudioOutputSelection()
        ? mediaDevices.audioOutput.select
        : undefined,
    ),
  };
}

/**
 * The camera's mute button and menu, with the background effects and a
 * preview of the camera.
 *
 * @param mediaDevices - The devices to offer, and whether the app may use
 *   the camera.
 * @param disableSwitcher$ - True to leave out the menu.
 * @param backgroundEffectsState$ - The background pipeline's state: whether
 *   effects run here, and the wait for the first.
 * @param camera$ - The camera as the pipeline has it, for the preview.
 * @param lowBandwidthMode$ - Whether the call's low bandwidth mode is on,
 *   which holds the camera off.
 */
export function createCameraMenuViewModel(
  scope: ObservableScope,
  muteStates: MuteStates,
  mediaDevices: MediaDevices,
  disableSwitcher$: Behavior<boolean>,
  backgroundEffectsState$: Observable<BackgroundEffectsState>,
  camera$: Observable<LocalVideoMediaTrack | null | undefined>,
  lowBandwidthMode$: Behavior<boolean>,
): MediaMenuViewModel {
  const { video } = muteStates;
  // Also false once the pipeline has failed to build this session.
  const supported$ = backgroundEffectsState$.pipe(
    map(({ supported }) => supported === true),
    distinctUntilChanged(),
  );
  const slow = !supportsModernBackgroundProcessors();
  const offered$ = combineLatest([disableSwitcher$, supported$]).pipe(
    map(([switcherDisabled, supported]) => !switcherDisabled && supported),
  );
  const refusal$ = new BehaviorSubject<BackgroundImageRefusal | undefined>(
    undefined,
  );
  const refuse = (reason: BackgroundImageRefusal["reason"]): void => {
    const refusal: BackgroundImageRefusal = {
      reason,
      // A later refusal is not this one's to dismiss.
      dismiss: () => {
        if (refusal$.value === refusal) refusal$.next(undefined);
      },
    };
    refusal$.next(refusal);
  };
  return {
    ...createStaticViewModel({
      outputOptions: [],
      selectedOutput: undefined,
      selectOutput: undefined,
      // TODO: As for the microphone, a native host could provide this.
      openPermissionSettings: undefined,
    }),
    enabled$: video.enabled$,
    busy$: video.syncing$,
    toggle$: scope.behavior(video.toggle$.pipe(map((t) => t ?? undefined))),
    askAgain$: scope.behavior(
      askAgain$(mediaDevices.permissions.camera, video),
    ),
    // Denied first: lifting low bandwidth mode would not turn the camera on
    unavailableReason$: scope.behavior(
      combineLatest([
        mediaDevices.permissions.camera.denied$,
        lowBandwidthMode$,
      ]).pipe(
        map(([denied, lowBandwidth]) =>
          denied
            ? ("permissionDenied" as const)
            : lowBandwidth
              ? ("lowBandwidthMode" as const)
              : undefined,
        ),
      ),
    ),
    options$: scope.behavior(
      options$(disableSwitcher$, mediaDevices.videoInput.available$),
    ),
    selected$: scope.behavior(
      mediaDevices.videoInput.selected$.pipe(map((s) => s?.id)),
    ),
    select$: constant(mediaDevices.videoInput.select),
    backgroundEffect$: scope.behavior(
      combineLatest([backgroundEffectSetting.value$, supported$]).pipe(
        map(([raw, supported]) =>
          supported ? serializeEffect(parseEffect(raw)) : "none",
        ),
      ),
    ),
    selectBackgroundEffect$: scope.behavior(
      offered$.pipe(
        map((offered) =>
          offered
            ? (id: string): void =>
                backgroundEffectSetting.setValue(
                  serializeEffect(parseEffect(id)),
                )
            : undefined,
        ),
      ),
    ),
    backgroundEffects$: scope.behavior(
      addedBackgrounds.added$.pipe(
        map((added) => backgroundEffectChoices(added ?? [])),
      ),
    ),
    backgroundEffectNotice$: scope.behavior(
      offered$.pipe(
        map((offered) =>
          !offered ? "unavailable" : slow ? "slow" : undefined,
        ),
      ),
    ),
    backgroundEffectSettling$: scope.behavior(
      backgroundEffectsState$.pipe(
        map(({ wait }) => wait !== undefined),
        distinctUntilChanged(),
      ),
      false,
    ),
    // Kept and offered, not put on: that waits for the user to choose it.
    addBackgroundImage$: scope.behavior(
      combineLatest([offered$, addedBackgrounds.added$]).pipe(
        map(([offered, added]) =>
          offered && (added?.length ?? 0) < maxAddedBackgrounds
            ? (file: File): void => {
                refusal$.next(undefined);
                addedBackgrounds.add(file).catch((e) => {
                  logger.warn("Could not keep that background", e);
                  refuse(e instanceof UnusableImage ? e.reason : "not-kept");
                });
              }
            : undefined,
        ),
      ),
    ),
    backgroundImageRefusal$: refusal$,
    // Muting stops the camera, and so its light.
    // The track outlives the mute, so its mute state is checked.
    cameraTrack$: scope.behavior(
      camera$.pipe(
        switchMap((camera) =>
          camera
            ? camera.muted$.pipe(map((muted) => (muted ? null : camera)))
            : of(null),
        ),
      ),
      null,
    ),
    removeBackgroundEffect$: scope.behavior(
      offered$.pipe(
        map((offered) =>
          offered
            ? (optionId: string): void => {
                const effect = parseEffect(optionId);
                if (effect.kind !== "added") return;
                // The selected effect can't be removed: that would leave no
                // effect selected.
                if (backgroundEffectSetting.getValue() === optionId) return;
                addedBackgrounds
                  .remove(effect.id)
                  .catch((e) =>
                    logger.warn("Could not remove that background", e),
                  );
              }
            : undefined,
        ),
      ),
    ),
  };
}

/** Forgets the device's refusal and turns it on, which opens it again. */
function askAgain$(
  permission: DevicePermission,
  muteState: Pick<MuteStates["audio"] | MuteStates["video"], "setEnabled$">,
): Observable<(() => void) | undefined> {
  return combineLatest([permission.forgetRefusal$, muteState.setEnabled$]).pipe(
    map(([forgetRefusal, setEnabled]) =>
      forgetRefusal && setEnabled
        ? (): void => {
            forgetRefusal();
            setEnabled(true);
          }
        : undefined,
    ),
  );
}

function backgroundEffectChoices(
  added: AddedBackground[],
): BackgroundEffectGridItem[] {
  return [
    { id: serializeEffect({ kind: "none" }), kind: "none", removable: false },
    { id: serializeEffect({ kind: "blur" }), kind: "blur", removable: false },
    ...shippedBackgrounds.map((background) => ({
      id: serializeEffect({ kind: "shipped", id: background.id }),
      kind: "image" as const,
      imageUrl: background.imagePath,
      removable: false,
    })),
    ...added.map((background) => ({
      id: serializeEffect({ kind: "added", id: background.id }),
      kind: "image" as const,
      imageUrl: background.url,
      removable: true,
    })),
  ];
}
