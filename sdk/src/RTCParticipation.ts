/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk";
import { type Logger } from "matrix-js-sdk/lib/logger";
import {
  type MatrixRTCSession as JsSdkRTCSession,
  MatrixRTCSessionEvent,
  MembershipManagerEvent,
  type Transport,
} from "matrix-js-sdk/lib/matrixrtc";
import { type CallMembershipIdentityParts } from "matrix-js-sdk/lib/matrixrtc/EncryptionManager";
import { type IMembershipManager } from "matrix-js-sdk/lib/matrixrtc/IMembershipManager";
import { deepCompare } from "matrix-js-sdk/lib/utils";
import {
  combineLatest,
  distinctUntilChanged,
  filter,
  from,
  fromEvent,
  map,
  Observable,
  scan,
} from "rxjs";
import { v4 as uuidv4 } from "uuid";

import {
  type ParticipationSlot,
  type DataMessage,
  type LocalRTCMember,
  type ParticipationState,
  type RemoteRTCMember,
  type RTCParticipation,
  type RTCParticipationOptions,
  type RTCSlotOptions,
} from "./api";
import {
  describeCombinedConnectionQuality,
  combinedConnectionQuality,
} from "./combinedConnectionQuality";
import { defaultSessionTimings, MatrixRTCMode } from "./config";
import { E2eeType } from "./encryption";
import { createHomeserverConnected$ } from "./matrixrtc/HomeserverConnected";
import { joinJsSdkSession } from "./matrixrtc/joinJsSdkSession";
import { createKeyRotationSuppressed$ } from "./matrixrtc/JsRtcSessionBehaviors";
import {
  createLocalMembership$,
  type PreparedTransport,
} from "./matrixrtc/LocalMembership";
import { discoverLocalTransport } from "./matrixrtc/LocalTransport";
import {
  createLocalRTCMember,
  createRemoteRTCMember,
} from "./matrixrtc/Members";
import {
  type MediaBackend,
  type MediaBackendContext,
  MediaConnectionState,
  type MediaKey,
} from "./media-backend/api";
import { createLivekitBackend } from "./media-backend/livekit/LivekitBackend";
import { findRemotePublishLivekitTransport } from "./media-backend/livekit/RemotePublishTransport";
import { participationState } from "./participationState";
import { generateItems } from "./reactive/observable";
import { type ObservableScope } from "./reactive/ObservableScope";
import { mapScoped } from "./utils/mapScoped";

/** What is needed for our own participation. */
export interface ParticipationDeps {
  client: Pick<
    MatrixClient,
    // Our own membership identity
    | "getUserId"
    | "getDeviceId"
    // Local transport discovery
    | "getDomain"
    | "getRTCTransports"
    // LiveKit auth: `getOpenIdToken` for the JWT service flow, `getLivekitToken`
    // for the client-server API flow (MSC4195), `delegateDelayedLeave` and
    // `baseUrl` for the delayed leave delegation and its probe
    | "getOpenIdToken"
    | "getLivekitToken"
    | "delegateDelayedLeave"
    | "baseUrl"
    // Homeserver connection: whether the client is syncing
    | "getSyncState"
    // `on`/`off`, to listen for:
    // - `ClientEvent.Sync` (homeserver connection)
    | "on"
    | "off"
  >;
  slot: ParticipationSlot;
  jsSdkSession: JsSdkRTCSession;
  slotOptions: RTCSlotOptions;
  logger: Logger;
}

/**
 * Our span in a slot: the backend, the local transport, the join state
 * machine and the members with the media it carries for them. Starts joining
 * at once and ends with `leave()`, which also ends `scope`.
 */
export function createRTCParticipation(
  scope: ObservableScope,
  {
    client,
    slot,
    jsSdkSession,
    slotOptions: { encryptionSystem },
    logger: parentLogger,
  }: ParticipationDeps,
  options: RTCParticipationOptions,
): RTCParticipation {
  const { matrixRTCMode } = options;
  const { roomId, members$ } = slot;
  // The full `{application}#{id}`, which the auth service and the other
  // members key the media room on
  const slotId = jsSdkSession.slotId;
  const logger = parentLogger.getChild("[RTCParticipation]");
  const userId = client.getUserId()!;
  const deviceId = client.getDeviceId()!;
  const timings = { ...defaultSessionTimings, ...options.timings };

  const ownMembershipIdentity: CallMembershipIdentityParts = {
    userId,
    deviceId,
    // A pre-sticky membership names itself `${userId}:${deviceId}`, and the
    // key transport stamps this id into every key event, so a uuid there
    // would name a member no peer can resolve
    memberId:
      matrixRTCMode === MatrixRTCMode.Matrix_2_0
        ? uuidv4()
        : `${userId}:${deviceId}`,
  };

  const backend = createBackend(scope, client, options, {
    roomId,
    slotId,
    ownMembershipIdentity,
    publish: options.publish,
    encryptionSystem,
    mediaKeys$: mediaKeys$(jsSdkSession),
    timings,
    logger,
  });
  if (options.receiveVideo === false) backend.setReceiveVideo(false);

  // If the backend is LiveKit, we check it for transports as well, as a
  // fallback: another member's SFU may let us publish (MSC4195). LiveKit only,
  // so it stays out of the backend interface
  const transportFromBackends = async (): Promise<Transport | null> =>
    backend.transportTypes.includes("m.livekit") ||
    backend.transportTypes.includes("livekit")
      ? findRemotePublishLivekitTransport({
          client,
          // A snapshot: if nobody with a usable SFU is here yet, the user has
          // to come back later rather than wait in a half-working lobby
          memberships: jsSdkSession.memberships,
          ownMembershipIdentity,
          roomId,
          slotId,
          logger,
        })
      : null;

  const preparedTransport$ = from(
    discoverLocalTransport(
      client,
      backend.transportTypes,
      options,
      transportFromBackends,
      logger,
    ).then(async (transport): Promise<PreparedTransport> => ({
      transport,
      ...(await backend.prepareLocalTransport(transport)),
    })),
  );

  const localMembership = createLocalMembership$({
    scope,
    delegateDelayedLeave: async (delayId) =>
      backend.delegateDelayedLeave(delayId),
    preparedTransport$,
    homeserverConnected: createHomeserverConnected$(
      scope,
      client,
      jsSdkSession,
      timings.syncDisconnectGracePeriodMs,
    ),
    joinMatrixRTC: (transport, delayedLeave) =>
      joinJsSdkSession(roomId, jsSdkSession, ownMembershipIdentity, transport, {
        encryptMedia: encryptionSystem.kind !== E2eeType.NONE,
        matrixRTCMode,
        sendNotificationType: options.sendNotificationType,
        callIntent: options.callIntent,
        applicationData: options.applicationData,
        timings,
        delayedLeave,
      }),
    membershipManagerError$: fromEvent(
      jsSdkSession,
      MatrixRTCSessionEvent.MembershipManagerError,
    ),
    matrixRTCSession: jsSdkSession,
    delayId$: scope.behavior(
      (
        fromEvent(
          jsSdkSession,
          MembershipManagerEvent.DelayIdChanged,
          // The re-emitted event carries the original emitter as the second argument
        ) as Observable<[string | undefined, IMembershipManager]>
      ).pipe(map(([delayId]) => delayId ?? null)),
      jsSdkSession.delayId ?? null,
    ),
    timings,
    logger,
  });

  const remoteMembers$ = scope.behavior<RemoteRTCMember[]>(
    members$.pipe(
      generateItems(
        "RTCParticipation remoteMembers",
        function* (members) {
          for (const member of members)
            if (!member.local) yield { keys: [member] as const, data: member };
        },
        (memberScope, member$) => {
          const { media, connection$ } = backend.mediaFor(
            memberScope,
            member$.value,
          );
          return createRemoteRTCMember(
            memberScope,
            member$.value,
            media,
            connection$,
          );
        },
      ),
    ),
  );

  // Matched by the identity we joined with: a stale membership of ours from
  // an earlier participation is `local` in the slot but is not this one
  const ownMember$ = scope.behavior(
    members$.pipe(
      map(
        (members) =>
          members.find(
            (member) =>
              member.local &&
              member.memberId === ownMembershipIdentity.memberId,
          ) ?? null,
      ),
    ),
  );
  const localMember$ = scope.behavior<LocalRTCMember | null>(
    mapScoped(scope, ownMember$, (_memberScope, member) =>
      createLocalRTCMember(
        member,
        backend.local,
        backend.local.mediaConnection$,
      ),
    ).pipe(map((member) => member ?? null)),
  );

  // A packet from an identity that is not a member is dropped, so a host only
  // ever hears from attested members
  const data$ = backend.data$.pipe(
    map(({ senderId, topic, text }): DataMessage | null => {
      const member = remoteMembers$.value.find((m) =>
        m.backendIdentities.includes(senderId),
      );
      if (member === undefined) {
        logger.warn(`Dropping data from ${senderId}: not a member`);
        return null;
      }
      return { member, topic, text };
    }),
    filter((message) => message !== null),
  );

  // Nothing leaves this device while it may already have been dropped from
  // the session: the member would show as away while still being heard
  localMembership.state$
    .pipe(
      map((membership) => membership.kind === "joined"),
      distinctUntilChanged(),
      scope.bind(),
    )
    .subscribe((publish) => backend.local.setPublishing(publish));

  const state$ = scope.behavior<ParticipationState>(
    combineLatest([
      localMembership.state$,
      backend.local.mediaConnection$,
    ]).pipe(
      scan(
        (previous, [membership, connection]) =>
          participationState(
            previous,
            membership,
            connection?.state ?? MediaConnectionState.Uninitialized,
          ),
        { kind: "waitingForTransport" } as ParticipationState,
      ),
      distinctUntilChanged(deepCompare),
    ),
  );

  const allConnectionsQuality$ = scope.behavior(
    backend.connections$.pipe(map(combinedConnectionQuality)),
  );
  allConnectionsQuality$
    .pipe(scope.bind())
    .subscribe((quality) =>
      logger.info(
        describeCombinedConnectionQuality(
          quality,
          backend.connections$.value,
          (connection) => connection === backend.local.mediaConnection$.value,
        ),
      ),
    );

  const leave = (): void => {
    if (state$.value.kind === "left") return;
    localMembership.leave();
    scope.end();
  };

  return {
    slot,
    leave,
    state$,
    localMember$,
    remoteMembers$,
    publish: async (request) => backend.local.publish(request),
    unpublish: async (source) => backend.local.unpublish(source),
    keyRotationSuppressed$: createKeyRotationSuppressed$(scope, jsSdkSession),
    mediaConnections$: backend.connections$,
    allConnectionsQuality$,
    setAudioOutputDeviceId: async (deviceId) =>
      backend.setAudioOutputDeviceId(deviceId),
    setReceiveVideo: (receive) => backend.setReceiveVideo(receive),
    sendData: async (topic, text) => backend.sendData(topic, text),
    data$,
  };
}

/** The host's backend, or LiveKit configured from the participation options. */
function createBackend(
  scope: ObservableScope,
  client: Pick<
    MatrixClient,
    // LiveKit auth: `getOpenIdToken` for the JWT service flow, `getLivekitToken`
    // for the client-server API flow (MSC4195), `delegateDelayedLeave` and
    // `baseUrl` for the delayed leave delegation and its probe
    "getOpenIdToken" | "getLivekitToken" | "delegateDelayedLeave" | "baseUrl"
  >,
  { backend, mediaQuality }: RTCParticipationOptions,
  context: MediaBackendContext,
): MediaBackend {
  if (backend) return backend(scope, context);
  return createLivekitBackend(scope, context, { client, mediaQuality });
}

/** The slot's per-participant keys: the ones it already holds on subscribe, then each new one. */
function mediaKeys$(session: JsSdkRTCSession): Observable<MediaKey> {
  return new Observable((subscriber) => {
    const onKey = (
      key: Uint8Array<ArrayBuffer>,
      index: number,
      _membership: CallMembershipIdentityParts,
      participantId: string,
    ): void => subscriber.next({ participantId, index, key });
    session.on(MatrixRTCSessionEvent.EncryptionKeyChanged, onKey);
    session.reemitEncryptionKeys();
    return () => session.off(MatrixRTCSessionEvent.EncryptionKeyChanged, onKey);
  });
}
