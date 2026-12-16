/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type ParticipationState } from "./api";
import { toMatrixRTCError } from "./errors";
import { type MembershipState } from "./matrixrtc/LocalMembership";
import { type MediaConnectionState } from "./media-backend/api";

/**
 * The membership, in priority order; `left` and `failed` are absorbing. The
 * local media connection only fails the participation with its error: whether
 * it is up is read off the connection, never here.
 */
export function participationState(
  previous: ParticipationState,
  membership: MembershipState,
  media: MediaConnectionState | Error,
): ParticipationState {
  if (membership.kind === "left") return { kind: "left" };
  if (previous.kind === "failed") return previous;
  if (membership.kind === "failed") return membership;
  if (media instanceof Error)
    return { kind: "failed", error: toMatrixRTCError(media) };
  if (membership.kind === "waitingForTransport") return membership;
  if (membership.kind === "joining") return { kind: "connecting" };
  if (membership.kind === "reconnecting") return membership;
  return { kind: "connected" };
}
