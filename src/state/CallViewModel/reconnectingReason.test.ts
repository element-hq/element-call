/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type BackendConnection,
  MediaConnectionState,
  type ParticipationState,
} from "@element-hq/matrixrtc-sdk";
import { describe, expect, it } from "vitest";

import { type CallReconnectingReason } from "../../analytics/PosthogEvents";
import { exampleTransport } from "../../utils/test";
import { reconnectingReason } from "./reconnectingReason";

function connection(state: BackendConnection["state"]): BackendConnection {
  return { transport: exampleTransport, state, resolved: undefined };
}

const connected: ParticipationState = { kind: "connected" };

describe("reconnectingReason", () => {
  it.each<
    [
      string,
      ParticipationState,
      BackendConnection | undefined,
      CallReconnectingReason | null,
    ]
  >([
    [
      "everything up",
      connected,
      connection(MediaConnectionState.Connected),
      null,
    ],
    [
      "the media dropped",
      connected,
      connection(MediaConnectionState.Reconnecting),
      "livekit",
    ],
    [
      "the homeserver dropped",
      { kind: "reconnecting", reason: "sync" },
      connection(MediaConnectionState.Connected),
      "sync",
    ],
    [
      "both dropped: the Matrix side gives the reason",
      { kind: "reconnecting", reason: "membership" },
      connection(MediaConnectionState.Reconnecting),
      "membership",
    ],
    [
      "still connecting for the first time",
      { kind: "connecting" },
      connection(MediaConnectionState.Connecting),
      null,
    ],
  ])("%s", (_name, state, localConnection, expected) => {
    expect(reconnectingReason(state, localConnection)).toBe(expected);
  });
});
