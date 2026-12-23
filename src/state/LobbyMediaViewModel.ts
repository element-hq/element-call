/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type Behavior,
  type LocalAudioMediaTrack,
  type LocalMedia,
  type LocalVideoMediaTrack,
  type ObservableScope,
  type PublishRequest,
  trackBySource$,
} from "@element-hq/matrixrtc-sdk";
import { logger as rootLogger } from "matrix-js-sdk/lib/logger";
import { combineLatest, debounceTime, map } from "rxjs";

import { type BackgroundEffectsState } from "./BackgroundEffects";
import {
  type CaptureSettings,
  publishRequest,
} from "./CallViewModel/CallViewModel";
import { type DevicePermission } from "./DevicePermissions";
import { followDevice, followProcessor } from "./localMediaControls";
import { type MediaDevices } from "./MediaDevices";
import { type MuteStates } from "./MuteStates";

export interface LobbyMediaViewModel {
  /** The camera, once open, for the preview. */
  videoTrack$: Behavior<LocalVideoMediaTrack | null>;
}

/**
 * The local media of the lobby: the devices the mute switches ask for, opened
 * ahead of the join on the media the join is then given, so that the call
 * publishes the very tracks the user previewed.
 */
export function createLobbyMediaViewModel(
  scope: ObservableScope,
  media: LocalMedia,
  muteStates: MuteStates,
  mediaDevices: MediaDevices,
  capture: CaptureSettings,
  /** No camera is opened while its pipeline is prepared: it would show the room without the processor. */
  backgroundEffectsState$: Behavior<BackgroundEffectsState>,
): LobbyMediaViewModel {
  const logger = rootLogger.getChild("[LobbyMedia]");
  const videoProcessor$ = scope.behavior(
    backgroundEffectsState$.pipe(map(({ processor }) => processor)),
  );
  const microphone$ = trackBySource$(
    scope,
    media.tracks$,
    "microphone",
  ) as Behavior<LocalAudioMediaTrack | undefined>;
  const camera$ = trackBySource$(scope, media.tracks$, "camera") as Behavior<
    LocalVideoMediaTrack | undefined
  >;

  // One could ask why this is not just done via followMuteStates.
  // The main purpose why this code exists is to handle the native browser permission
  // prompts properly.
  // no prompt if everything is muted, shared prompt if both are requested.
  const opening = new Set<PublishRequest["source"]>();
  const { permissions } = mediaDevices;
  const permission = (source: PublishRequest["source"]): DevicePermission =>
    source === "microphone" ? permissions.microphone : permissions.camera;
  const switchOff = (source: PublishRequest["source"]): void =>
    (source === "microphone"
      ? muteStates.audio
      : muteStates.video
    ).setEnabled$.value?.(false);
  combineLatest([
    muteStates.audio.enabled$,
    muteStates.video.enabled$,
    microphone$,
    camera$,
    backgroundEffectsState$,
    permissions.microphone.known$,
    permissions.camera.known$,
    permissions.microphone.denied$,
    permissions.camera.denied$,
  ])
    .pipe(debounceTime(0), scope.bind())
    .subscribe(
      ([
        audio,
        video,
        microphone,
        camera,
        { wait },
        micKnown,
        camKnown,
        micDenied,
        camDenied,
      ]) => {
        const open: PublishRequest[] = [];
        // A denied device is switched off and not asked for: in a shared open
        // its refusal would fail the other device too
        if (audio && micDenied) switchOff("microphone");
        else if (
          audio &&
          microphone === undefined &&
          !opening.has("microphone")
        )
          open.push(publishRequest("microphone", mediaDevices, capture));
        if (video && camDenied) switchOff("camera");
        else if (
          video &&
          camera === undefined &&
          !opening.has("camera") &&
          wait !== "preparing"
        )
          open.push(
            publishRequest(
              "camera",
              mediaDevices,
              capture,
              videoProcessor$.value,
            ),
          );
        // Nothing is opened before the browser has said what it blocks
        if (open.length > 0 && micKnown && camKnown) {
          for (const { source } of open) opening.add(source);
          media
            .capture(open)
            .then(() => {
              for (const { source } of open) permission(source).reportOpened();
            })
            .catch((e) => {
              logger.error("Failed to open the devices", e);
              // A device that cannot be opened leaves its switch off
              for (const { source } of open) {
                permission(source).reportFailed(e);
                switchOff(source);
              }
            })
            .finally(() => {
              for (const { source } of open) opening.delete(source);
            });
        }
        // The camera is closed rather than muted, so that its light goes off
        if (!video && camera !== undefined) media.release("camera");
        if (microphone !== undefined && microphone.muted$.value === audio)
          microphone.setEnabled(audio).catch((e) => {
            logger.error("Failed to mute the microphone", e);
          });
      },
    );

  followDevice(
    scope,
    microphone$,
    mediaDevices.audioInput,
    "microphone",
    logger,
  );
  followDevice(scope, camera$, mediaDevices.videoInput, "camera", logger);
  followProcessor(scope, camera$, videoProcessor$, logger);

  return {
    videoTrack$: scope.behavior(camera$.pipe(map((camera) => camera ?? null))),
  };
}
