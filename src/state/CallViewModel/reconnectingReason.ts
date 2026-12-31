/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type BackendConnection,
  type Behavior,
  MediaConnectionState,
  type ObservableScope,
  type ParticipationState,
  type RTCParticipation,
} from "@element-hq/matrixrtc-sdk";
import { combineLatest, map, of, scan, switchMap } from "rxjs";

export type CallReconnectingReason =
  | "sync"
  | "membership"
  | "probablyLeft"
  | "livekit";

/**
 * Why the call is reconnecting, or null while it is not. The participation's
 * state is the MatrixRTC one and wins, since the media is worth little while
 * the Matrix side is down; a media drop shows only on the connection the local
 * member publishes on. `mediaWasUp` is whether that connection has been
 * connected before: `connected` does not say, and until then the media is
 * connecting for the first time, not reconnecting.
 *
 * Only exported for tests.
 */
export function reconnectingReason(
  state: ParticipationState,
  localConnection: BackendConnection | undefined,
  mediaWasUp: boolean,
): CallReconnectingReason | null {
  if (state.kind === "reconnecting") return state.reason;
  // An error is not a drop: the participation fails with it
  const mediaDown =
    localConnection !== undefined &&
    !(localConnection.state instanceof Error) &&
    localConnection.state !== MediaConnectionState.Connected;
  return state.kind === "connected" && mediaWasUp && mediaDown
    ? "livekit"
    : null;
}

/**
 * {@link reconnectingReason} over the life of a participation, remembering
 * whether the local media connection has been up.
 */
export function createReconnectingReason$(
  scope: ObservableScope,
  participation: Pick<RTCParticipation, "state$" | "localMember$">,
): Behavior<CallReconnectingReason | null> {
  return scope.behavior(
    combineLatest([
      participation.state$,
      participation.localMember$.pipe(
        switchMap((member) => member?.mediaConnection$ ?? of(undefined)),
      ),
    ]).pipe(
      scan(
        ({ mediaWasUp: wasUp }, [state, connection]) => {
          const mediaWasUp =
            wasUp || connection?.state === MediaConnectionState.Connected;
          return {
            mediaWasUp,
            reason: reconnectingReason(state, connection, mediaWasUp),
          };
        },
        { mediaWasUp: false, reason: null as CallReconnectingReason | null },
      ),
      map(({ reason }) => reason),
    ),
  );
}
