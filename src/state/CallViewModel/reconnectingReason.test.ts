/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type BackendConnection,
  type LocalRTCMember,
  MediaConnectionState,
  type ParticipationState,
} from "@element-hq/matrixrtc-sdk";
import { BehaviorSubject } from "rxjs";
import { describe, expect, it } from "vitest";

import { type CallReconnectingReason } from "../../analytics/PosthogEvents";
import { exampleTransport, testScope } from "../../utils/test";
import {
  createReconnectingReason$,
  reconnectingReason,
} from "./reconnectingReason";

function connection(state: BackendConnection["state"]): BackendConnection {
  return {
    transport: exampleTransport,
    serverName: "example.org",
    state,
    resolved: undefined,
    quality: null,
  };
}

const connected: ParticipationState = { kind: "connected" };

describe("reconnectingReason", () => {
  it.each<
    [
      string,
      ParticipationState,
      BackendConnection | undefined,
      boolean,
      CallReconnectingReason | null,
    ]
  >([
    [
      "everything up",
      connected,
      connection(MediaConnectionState.Connected),
      true,
      null,
    ],
    [
      "the media dropped",
      connected,
      connection(MediaConnectionState.Reconnecting),
      true,
      "livekit",
    ],
    [
      "the homeserver dropped",
      { kind: "reconnecting", reason: "sync" },
      connection(MediaConnectionState.Connected),
      true,
      "sync",
    ],
    [
      "both dropped: the Matrix side gives the reason",
      { kind: "reconnecting", reason: "membership" },
      connection(MediaConnectionState.Reconnecting),
      true,
      "membership",
    ],
    [
      "still joining",
      { kind: "connecting" },
      connection(MediaConnectionState.Connecting),
      false,
      null,
    ],
    [
      "joined, the media connecting for the first time",
      connected,
      connection(MediaConnectionState.Connecting),
      false,
      null,
    ],
    [
      "the homeserver dropped before the media ever came up",
      { kind: "reconnecting", reason: "sync" },
      connection(MediaConnectionState.Connecting),
      false,
      "sync",
    ],
  ])("%s", (_name, state, localConnection, mediaWasUp, expected) => {
    expect(reconnectingReason(state, localConnection, mediaWasUp)).toBe(
      expected,
    );
  });
});

describe("createReconnectingReason$", () => {
  it("reports a media drop only once the media has been up", () => {
    const state$ = new BehaviorSubject<ParticipationState>({
      kind: "connecting",
    });
    const mediaConnection$ = new BehaviorSubject<BackendConnection | undefined>(
      undefined,
    );
    const localMember$ = new BehaviorSubject<LocalRTCMember | null>(null);
    const reason$ = createReconnectingReason$(testScope(), {
      state$,
      localMember$,
    });
    expect(reason$.value).toBeNull();

    // Joined ahead of the media: connecting for the first time
    localMember$.next({ mediaConnection$ } as unknown as LocalRTCMember);
    state$.next(connected);
    mediaConnection$.next(connection(MediaConnectionState.Connecting));
    expect(reason$.value).toBeNull();

    mediaConnection$.next(connection(MediaConnectionState.Connected));
    expect(reason$.value).toBeNull();

    mediaConnection$.next(connection(MediaConnectionState.Reconnecting));
    expect(reason$.value).toBe("livekit");

    mediaConnection$.next(connection(MediaConnectionState.Connected));
    expect(reason$.value).toBeNull();
  });
});
