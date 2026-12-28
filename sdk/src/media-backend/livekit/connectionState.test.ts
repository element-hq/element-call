/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { ConnectionState as LivekitConnectionState } from "livekit-client";
import { describe, it } from "vitest";

import { withTestScheduler } from "../../utils/test";
import { MediaConnectionState } from "../api";
import { type ConnectionState } from "./Connection";
import { mediaConnectionStates } from "./connectionState";

describe("mediaConnectionStates", () => {
  it("reports the room's Disconnected as Connecting until it has connected once", () => {
    withTestScheduler(({ cold, expectObservable }) => {
      expectObservable(
        mediaConnectionStates(
          cold<ConnectionState>("iadcCrRCd", {
            i: { state: "initialized" },
            a: { state: "authenticating" },
            d: lk(LivekitConnectionState.Disconnected),
            c: lk(LivekitConnectionState.Connecting),
            C: lk(LivekitConnectionState.Connected),
            r: lk(LivekitConnectionState.SignalReconnecting),
            R: lk(LivekitConnectionState.Reconnecting),
          }),
        ),
      ).toBe("iaccCrrCd", {
        i: MediaConnectionState.Initialized,
        a: MediaConnectionState.Preparing,
        c: MediaConnectionState.Connecting,
        C: MediaConnectionState.Connected,
        r: MediaConnectionState.Reconnecting,
        d: MediaConnectionState.Disconnected,
      });
    });
  });
});

function lk(livekitState: LivekitConnectionState): ConnectionState {
  return { state: "authenticated", livekitState };
}
