/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { test, expect } from "vitest";
import {
  RTC_CALL_INTENT_AUDIO,
  RTC_CALL_INTENT_VIDEO,
  type RTCCallIntent,
} from "matrix-js-sdk/lib/matrixrtc";

import { calculateInitialMuteState } from "./initialMuteState";

test.each<{
  callIntent: RTCCallIntent;
  allowJoinUnmutedViaIntent: boolean;
}>([
  { callIntent: RTC_CALL_INTENT_AUDIO, allowJoinUnmutedViaIntent: false },
  { callIntent: RTC_CALL_INTENT_AUDIO, allowJoinUnmutedViaIntent: true },
  { callIntent: RTC_CALL_INTENT_VIDEO, allowJoinUnmutedViaIntent: false },
  { callIntent: RTC_CALL_INTENT_VIDEO, allowJoinUnmutedViaIntent: true },
  { callIntent: "unknown", allowJoinUnmutedViaIntent: false },
  { callIntent: "unknown", allowJoinUnmutedViaIntent: true },
])(
  "Should allow to unmute on start if not skipping lobby (callIntent: $callIntent, allowJoinUnmutedViaIntent: $allowJoinUnmutedViaIntent)",
  ({ callIntent, allowJoinUnmutedViaIntent }) => {
    const { audioEnabled, videoEnabled } = calculateInitialMuteState(
      false,
      callIntent,
      allowJoinUnmutedViaIntent,
      true,
      true,
    );
    expect(audioEnabled).toBe(true);
    expect(videoEnabled).toBe(callIntent !== RTC_CALL_INTENT_AUDIO);
  },
);

test.each<{
  callIntent: RTCCallIntent;
}>([
  { callIntent: RTC_CALL_INTENT_AUDIO },
  { callIntent: RTC_CALL_INTENT_VIDEO },
  { callIntent: "unknown" },
])(
  "Should always mute on start if skipping lobby and the host does not vouch for the intent (callIntent: $callIntent)",
  ({ callIntent }) => {
    const { audioEnabled, videoEnabled } = calculateInitialMuteState(
      true,
      callIntent,
      false,
      true,
      true,
    );
    expect(audioEnabled).toBe(false);
    expect(videoEnabled).toBe(false);
  },
);

test.each<{
  callIntent: RTCCallIntent;
}>([
  { callIntent: RTC_CALL_INTENT_AUDIO },
  { callIntent: RTC_CALL_INTENT_VIDEO },
  { callIntent: "unknown" },
])(
  "Can start unmuted if skipping lobby and the host vouches for the intent (callIntent: $callIntent)",
  ({ callIntent }) => {
    const { audioEnabled, videoEnabled } = calculateInitialMuteState(
      true,
      callIntent,
      true,
      true,
      true,
    );
    expect(audioEnabled).toBe(true);
    expect(videoEnabled).toBe(callIntent !== RTC_CALL_INTENT_AUDIO);
  },
);

test.each<{
  initialAudioEnabled: boolean;
  initialVideoEnabled: boolean;
}>([
  { initialAudioEnabled: false, initialVideoEnabled: true },
  { initialAudioEnabled: true, initialVideoEnabled: false },
  { initialAudioEnabled: false, initialVideoEnabled: false },
])(
  "Should start the devices the intent disables muted, even if allowed unmuted (initialAudioEnabled: $initialAudioEnabled, initialVideoEnabled: $initialVideoEnabled)",
  ({ initialAudioEnabled, initialVideoEnabled }) => {
    const { audioEnabled, videoEnabled } = calculateInitialMuteState(
      false,
      RTC_CALL_INTENT_VIDEO,
      true,
      initialAudioEnabled,
      initialVideoEnabled,
    );
    expect(audioEnabled).toBe(initialAudioEnabled);
    expect(videoEnabled).toBe(initialVideoEnabled);
  },
);
