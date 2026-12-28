/*
Copyright 2023, 2024 New Vector Ltd.
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type Behavior,
  type ObservableScope,
  type RemoteRTCMember,
  trackBySource$,
} from "@element-hq/matrixrtc-sdk";
import { logger } from "matrix-js-sdk/lib/logger";
import { combineLatest, map, of, switchMap } from "rxjs";

import { mediaInterrupted } from "../ServiceInterruptionsViewModel";
import { createVolumeControls, type VolumeControls } from "../VolumeControls";
import { type MediaMember } from "./MemberMediaViewModel";
import {
  type BaseUserMediaInputs,
  type BaseUserMediaViewModel,
  createBaseUserMedia,
} from "./UserMediaViewModel";

export interface RemoteUserMediaViewModel
  extends BaseUserMediaViewModel, VolumeControls {
  local: false;
  /**
   * Whether this user's media is on its way rather than flowing: it has not
   * arrived yet, or the connection it arrives over is down.
   */
  reconnecting$: Behavior<boolean>;
}

export interface RemoteUserMediaInputs extends Omit<
  BaseUserMediaInputs,
  "member"
> {
  member: MediaMember & Pick<RemoteRTCMember, "mediaConnection$">;
  pretendToBeDisconnected$: Behavior<boolean>;
  /** Whether the call has stopped receiving video, while the sender may still be sending it. */
  videoPaused$: Behavior<boolean>;
}

export function createRemoteUserMedia(
  scope: ObservableScope,
  { pretendToBeDisconnected$, videoPaused$, ...inputs }: RemoteUserMediaInputs,
): RemoteUserMediaViewModel {
  const baseUserMedia = createBaseUserMedia(scope, inputs);

  const reconnecting$ = scope.behavior(
    combineLatest(
      [
        inputs.transport$,
        inputs.member.tracks$,
        inputs.member.mediaConnection$,
      ],
      (transport, tracks, connection) =>
        // Without a transport the user is not attempting to publish anywhere
        // and so we shouldn't expect media. (They might be a subscribe-only
        // bot for example.)
        (transport !== undefined && tracks === null) ||
        mediaInterrupted(connection),
    ),
  );
  reconnecting$.pipe(scope.bind()).subscribe((reconnecting) => {
    logger.info(`[RemoteUserMedia ${inputs.id}] reconnecting=${reconnecting}`);
  });

  return {
    ...baseUserMedia,
    ...createVolumeControls(scope, {
      pretendToBeDisconnected$,
      sink$: scope.behavior(
        trackBySource$(scope, inputs.member.tracks$, "microphone").pipe(
          map((track) => (volume: number) => track?.setVolume(volume)),
        ),
      ),
    }),
    local: false,
    speaking$: scope.behavior(
      pretendToBeDisconnected$.pipe(
        switchMap((disconnected) =>
          disconnected ? of(false) : baseUserMedia.speaking$,
        ),
      ),
    ),
    videoEnabled$: scope.behavior(
      combineLatest([pretendToBeDisconnected$, videoPaused$]).pipe(
        switchMap(([disconnected, paused]) =>
          disconnected || paused ? of(false) : baseUserMedia.videoEnabled$,
        ),
      ),
    ),
    reconnecting$,
  };
}
