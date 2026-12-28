/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/lib/logger";
import {
  RTC_CALL_INTENT_AUDIO,
  type RTCCallIntent,
} from "matrix-js-sdk/lib/matrixrtc";

/**
 * Calculates the initial mute state for media devices based on configuration.
 *
 * It is not always possible to start the call with audio/video unmuted due to
 * privacy concerns. This function encapsulates the logic to determine the
 * appropriate initial state.
 *
 * @param allowJoinUnmutedViaIntent Whether the host vouches for the intent
 *   enough to start the user unmuted without a lobby (see
 *   `HostBridge.allowJoinUnmutedViaIntent`).
 * @param initialAudioEnabled Whether the intent lets the microphone start on
 *   (see `UrlConfiguration.initialAudioEnabled`). Only ever turns it off.
 * @param initialVideoEnabled Whether the intent lets the camera start on (see
 *   `UrlConfiguration.initialVideoEnabled`). Only ever turns it off.
 */
export function calculateInitialMuteState(
  skipLobby: boolean,
  callIntent: RTCCallIntent | undefined,
  allowJoinUnmutedViaIntent: boolean,
  initialAudioEnabled: boolean,
  initialVideoEnabled: boolean,
): { audioEnabled: boolean; videoEnabled: boolean } {
  logger.debug(
    `calculateInitialMuteState: skipLobby=${skipLobby}, callIntent=${callIntent} allowJoinUnmutedViaIntent=${allowJoinUnmutedViaIntent} initialAudioEnabled=${initialAudioEnabled} initialVideoEnabled=${initialVideoEnabled}`,
  );

  if (skipLobby && !allowJoinUnmutedViaIntent) {
    // The lobby is skipped, so the user gets no chance to adjust their devices
    // before joining, and nobody has vouched for the intent: default to muted
    // to protect their privacy.
    return {
      audioEnabled: false,
      videoEnabled: false,
    };
  }

  // A host that vouches for the intent is a trusted environment, so it allows
  // unmuted by default. Same for when showing a lobby, as users can adjust
  // their settings there. Additionally, if the call intent is "m.audio", we
  // disable video by default. The intent can still start either off.
  return {
    audioEnabled: initialAudioEnabled,
    videoEnabled: initialVideoEnabled && callIntent != RTC_CALL_INTENT_AUDIO,
  };
}
