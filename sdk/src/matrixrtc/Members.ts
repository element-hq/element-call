/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type CallMembership } from "matrix-js-sdk/lib/matrixrtc";
import { deepCompare } from "matrix-js-sdk/lib/utils";
import { combineLatest, distinctUntilChanged, map } from "rxjs";

import {
  type BackendConnection,
  type LocalRTCMember,
  type RemoteRTCMember,
  type RTCMember,
} from "../api";
import { type LocalMemberMedia, type MemberMedia } from "../media-api";
import { MediaConnectionState } from "../media-backend/api";
import { type Behavior } from "../reactive/Behavior";
import { type ObservableScope } from "../reactive/ObservableScope";
import { serverNameOfTransport } from "../utils/serverName";
import { type createMatrixMemberMetadata$ } from "./MatrixMemberMetadata";

/** What every member is built from, besides its own membership. */
export interface MemberContext {
  metadata: ReturnType<typeof createMatrixMemberMetadata$>;
  /** Whose memberships are `local`. */
  own: { userId: string; deviceId: string };
}

/** Everything that tells one membership from another, for keying items. */
export function membershipKeys(
  membership: CallMembership,
): [string, string, string, string] {
  return [
    membership.userId,
    membership.deviceId,
    membership.memberId,
    membership.rtcBackendIdentity,
  ];
}

/** The slot's view of a membership: identity, room state and transport, no media. */
export function createRTCMember(
  scope: ObservableScope,
  membership$: Behavior<CallMembership>,
  { metadata, own }: MemberContext,
): RTCMember {
  const { userId, deviceId, memberId, rtcBackendIdentity, backendIdentities } =
    membership$.value;
  return {
    local: userId === own.userId && deviceId === own.deviceId,
    // Read off the membership for now; the backend will derive them once the
    // identity scheme is its own and not the js-sdk's
    rtcBackendIdentity,
    backendIdentities,
    userId,
    deviceId,
    memberId,
    matrixEventId$: scope.behavior(
      membership$.pipe(
        map((membership) => membership.eventId),
        distinctUntilChanged(),
      ),
    ),
    displayName$: scope.behavior(
      metadata
        .createDisplayNameBehavior$(scope, userId)
        .pipe(map((name) => name ?? userId)),
    ),
    avatarUrl$: metadata.createAvatarUrlBehavior$(scope, userId),
    mediaConnection$: scope.behavior(
      membership$.pipe(
        map((membership) => membership.getTransport()),
        distinctUntilChanged(deepCompare),
        // Nothing connects to a transport for the slot alone: a participation
        // puts the backend's connection in its place on its own members
        map((transport): BackendConnection | undefined => {
          if (transport === undefined) return undefined;
          const uninitialisedConnection = {
            transport,
            serverName: serverNameOfTransport(transport, userId),
            state: MediaConnectionState.Uninitialized,
            // no resolved transport for uninitialised connection's
            resolved: undefined,
            quality: null,
          };
          return uninitialisedConnection;
        }),
      ),
    ),
    applicationData$: scope.behavior(
      membership$.pipe(
        map((membership) => membership.applicationData),
        distinctUntilChanged(deepCompare),
      ),
    ),
  };
}

/**
 * The participation's view of a remote member: the slot's member plus its
 * media, on the connection that carries it. While the backend holds no
 * connection for the member's transport, the slot member's uninitialized one
 * stays, so the transport can still be read.
 *
 * @param connection$ - The backend's connection for the member; undefined while it holds none.
 */
export function createRemoteRTCMember(
  scope: ObservableScope,
  member: RTCMember,
  media: MemberMedia,
  connection$: Behavior<BackendConnection | undefined>,
): RemoteRTCMember {
  return {
    ...member,
    local: false,
    ...media,
    mediaConnection$: scope.behavior(
      combineLatest([connection$, member.mediaConnection$]).pipe(
        map(([connection, uninitialized]) => connection ?? uninitialized),
      ),
    ),
  };
}

export function createLocalRTCMember(
  member: RTCMember,
  { tracks$, encryptionError$ }: LocalMemberMedia,
  /** The connection we publish on, in place of the slot member's. */
  mediaConnection$: Behavior<BackendConnection | undefined>,
): LocalRTCMember {
  return {
    ...member,
    local: true,
    tracks$,
    encryptionError$,
    mediaConnection$,
  };
}
