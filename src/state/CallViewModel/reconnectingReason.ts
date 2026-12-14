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

import { type CallReconnectingReason } from "../../analytics/PosthogEvents";

/**
 * Why the call is reconnecting, or null while it is not. The participation's
 * state is the MatrixRTC one and wins, since the media is worth little while
 * the Matrix side is down; a media drop shows only on the connection the local
 * member publishes on.
 */
export function reconnectingReason(
  state: ParticipationState,
  localConnection: BackendConnection | undefined,
): CallReconnectingReason | null {
  if (state.kind === "reconnecting") return state.reason;
  // `connected` means the media has been up once, so anything else on the
  // connection is a drop. An error is not: the participation fails with it
  const mediaDown =
    localConnection !== undefined &&
    !(localConnection.state instanceof Error) &&
    localConnection.state !== MediaConnectionState.Connected;
  return state.kind === "connected" && mediaDown ? "livekit" : null;
}
