/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk";
import { type Logger } from "matrix-js-sdk/lib/logger";
import {
  isUnstableLivekitTransport,
  type Transport,
} from "matrix-js-sdk/lib/matrixrtc";
import {
  BehaviorSubject,
  combineLatest,
  distinctUntilChanged,
  map,
  type Observable,
  of,
  scan,
  switchMap,
} from "rxjs";

import { type BackendConnection, type RTCMember } from "../../api";
import { type MediaQuality } from "../../config";
import { MatrixRTCError, toMatrixRTCError } from "../../errors";
import { type MemberMedia } from "../../media-api";
import { type Behavior } from "../../reactive/Behavior";
import {
  Epoch,
  type ObservableScope,
  trackEpoch,
} from "../../reactive/ObservableScope";
import { mapScoped } from "../../utils/mapScoped";
import { serverNameOf, serverNameOfTransport } from "../../utils/serverName";
import {
  type MediaBackend,
  type MediaBackendContext,
  MediaConnectionState,
  type TransportCapabilities,
} from "../api";
import {
  type AuthenticatedTransport,
  authenticateWithFallback,
  chooseAuthFlow,
  delegateDelayedLeave,
  type TransportLocator,
} from "./auth";
import { type Connection } from "./Connection";
import { LivekitConnectionFactory } from "./ConnectionFactory";
import { ConnectionMap, createConnectionMap$ } from "./ConnectionMap";
import { toMediaConnectionState } from "./connectionState";
import { createDataChannel$ } from "./DataChannel";
import { createKeyProvider } from "./KeyProvider";
import {
  createLivekitMemberMedia,
  participantSourcesEqual,
} from "./LivekitMemberMedia";
import { createLivekitLocalMedia } from "./LocalMedia";
import {
  convertToApiResolvedTransport,
  createResolvedTransportMap$,
  type LocalResolvedTransport,
  transportKey,
  type TransportResolution,
} from "./ResolvedTransports";

export interface LivekitBackendOptions {
  /**
   * `getOpenIdToken` for the JWT service flow, the MSC4195 methods for the
   * client-server API flow, `baseUrl` for the delegation handover.
   */
  client: Pick<
    MatrixClient,
    "getOpenIdToken" | "getLivekitToken" | "delegateDelayedLeave" | "baseUrl"
  >;
  mediaQuality?: MediaQuality;
}

/**
 * MatrixRTC media over LiveKit SFUs. Every transport in use is resolved to a
 * token, for its role, through the homeserver or the transport's JWT service;
 * one connection is held per LiveKit room those tokens lead to, the local
 * one published on, every other one subscribed to.
 */
export function createLivekitBackend(
  scope: ObservableScope,
  {
    roomId,
    slotId,
    ownMembershipIdentity,
    publish: requestsOrMedia,
    encryptionSystem,
    mediaKeys$,
    timings,
    logger: parentLogger,
  }: MediaBackendContext,
  { client, mediaQuality }: LivekitBackendOptions,
): MediaBackend {
  const logger = parentLogger.getChild("[LivekitBackend]");
  const [publish, media] = Array.isArray(requestsOrMedia)
    ? [requestsOrMedia, undefined]
    : [requestsOrMedia.requests, requestsOrMedia];
  const keyProvider = createKeyProvider(encryptionSystem, mediaKeys$, logger);
  const transports = createTransportRegistry(scope);
  const localTransport$ = new BehaviorSubject<LocalResolvedTransport | null>(
    null,
  );
  const audioOutputDeviceId$ = new BehaviorSubject<string | undefined>(
    undefined,
  );
  // What there is to report of the local transport before its connection
  // exists: the token being fetched, or the failure to get one
  const localPreparation$ = new BehaviorSubject<BackendConnection | undefined>(
    undefined,
  );
  const receiveVideo$ = new BehaviorSubject(true);
  const connectionFactory = new LivekitConnectionFactory(
    publish,
    audioOutputDeviceId$,
    receiveVideo$,
    keyProvider,
    mediaQuality,
  );

  // Two layers, both built once the local transport holds its token: every
  // transport in use resolved to a token, then one connection per LiveKit
  // room those tokens lead to
  const connectionMap$ = scope.behavior<Epoch<ConnectionMap>>(
    mapScoped(scope, localTransport$, (mapScope, local) =>
      createConnectionMap$({
        scope: mapScope,
        connectionFactory,
        resolvedTransports$: createResolvedTransportMap$({
          scope: mapScope,
          local,
          remoteTransports$: transports.transports$,
          client,
          ownMembershipIdentity,
          roomId,
          slotId,
          logger,
        }),
        logger,
      }),
    ).pipe(switchMap((map$) => map$ ?? of(new Epoch(new ConnectionMap())))),
  );

  // What the API reports per transport in use, read off both layers: the
  // token request until the transport is resolved, its connection from then on
  const backendConnections$ = scope.behavior(
    connectionMap$.pipe(
      switchMap(({ value: connections }) => {
        const resolutions = connections.resolvedTransports?.all() ?? [];
        if (resolutions.length === 0) return of([]);
        return combineLatest(
          resolutions.map((resolution) =>
            backendConnection$(
              resolution,
              connections.getConnectionForTransport(resolution.locator),
            ),
          ),
        );
      }),
      // An entry that reads the same is the same object, so that
      // `connections$` and the members hold one entry per transport and a
      // host can tell by identity which is whose
      scan(
        (previous, entries) =>
          new Map(
            entries.map((next) => {
              const key = transportKey(next);
              const last = previous.get(key);
              return [key, last && sameEntry(last, next) ? last : next];
            }),
          ),
        new Map<string, BackendConnection & TransportLocator>(),
      ),
    ),
    new Map<string, BackendConnection & TransportLocator>(),
  );

  const localMedia_ = createLivekitLocalMedia({
    scope,
    connectionMap$,
    publish,
    media,
    audioOutputDeviceId$,
    encryptionSystem,
    logger,
  });

  const ownServerName = serverNameOf(ownMembershipIdentity.userId);

  /**
   * Fetches the token we publish with, then sets `localTransport$`, the
   * transport we publish on. As a side effect, this creates the connection
   * map, which lets subscribing connections start, too: none of them asks for
   * a token before ours is in hand.
   *
   * Reports whether the service that issued the token can take over the
   * delayed leave.
   */
  const prepareLocalTransport = async (
    transport: Transport,
  ): Promise<TransportCapabilities> => {
    if (!isUnstableLivekitTransport(transport))
      throw new MatrixRTCError(`Not a LiveKit transport: ${transport.type}`);
    const serverName = serverNameOfTransport(
      transport,
      ownMembershipIdentity.userId,
    );
    const preparation = { transport, serverName, resolved: undefined };
    localPreparation$.next({
      ...preparation,
      state: MediaConnectionState.Preparing,
    });
    // The membership is only sent once we hold the publisher token, so that
    // the LiveKit room exists before anyone subscribes to it: a subscriber
    // lacks the permission to create it and would fail without retrying
    let authenticated: AuthenticatedTransport;
    try {
      authenticated = await authenticateWithFallback({
        client,
        membership: ownMembershipIdentity,
        transport,
        serverName,
        roomId,
        slotId,
        role: "publisher",
        logger,
      });
    } catch (e) {
      const error = toMatrixRTCError(e);
      localPreparation$.next({ ...preparation, state: error });
      throw error;
    }
    const { flow, config } = authenticated;
    localTransport$.next({
      transport,
      serverName,
      // The flow our own token came through is the one every transport that
      // leaves the choice is reached through
      csApiUsable: flow.kind === "csApi",
      config,
    });
    if (serverName !== ownServerName) {
      // Our homeserver only takes over leaves for its own SFUs
      logger.info(
        `Publishing on a remote SFU of ${serverName}, delegation is not possible`,
      );
      return { canDelegateDelayedLeave: false };
    }
    // Delegation goes through the flow that issued the token
    if (flow.kind === "csApi") {
      // If the client-server authentication endpoint is available, the delegation
      // endpoint is available, too. Both have been released together in lk-jwt-service.
      return { canDelegateDelayedLeave: true };
    }
    // The OpenID flow was used but the lk-jwt-instance may still predate delegation. Check
    // if the delegation endpoint is supported.
    return {
      canDelegateDelayedLeave: await supportsDelegation(
        `${flow.serviceUrl}/delegate_delayed_leave`,
        `transport ${flow.serviceUrl}`,
        logger,
      ),
    };
  };

  const delegateLeave = async (delayId: string): Promise<void> => {
    const local = localTransport$.value;
    if (local === null)
      throw new MatrixRTCError("No local transport to delegate the leave to");
    await delegateDelayedLeave({
      client,
      membership: ownMembershipIdentity,
      flow: chooseAuthFlow(local.transport, local.csApiUsable),
      roomId,
      slotId,
      delayId,
      delayTimeoutMs: timings.delegatedDelayedLeave.delay_ms,
      logger,
    });
  };

  const mediaFor = (
    memberScope: ObservableScope,
    member: RTCMember,
  ): {
    media: MemberMedia;
    connection$: Behavior<BackendConnection | undefined>;
  } => {
    const { backendIdentities } = member;
    const locator$ = memberScope.behavior(
      member.mediaConnection$.pipe(
        map((connection) => locatorOf(connection?.transport, member.userId)),
        distinctUntilChanged(
          (a, b) => (a && transportKey(a)) === (b && transportKey(b)),
        ),
      ),
    );
    transports.follow(memberScope, locator$);

    const source$ = memberScope.behavior(
      combineLatest([locator$, connectionMap$]).pipe(
        map(([locator, { value: connections }]) => {
          if (locator === undefined) return null;
          const connection = connections.getConnectionForTransport(locator);
          // A member advertising both a `url` and a `livekit_service_url` may
          // have authenticated through either flow, under either identity
          const participants = connections
            .getParticipantsForTransport(locator)
            .filter((p) => backendIdentities.includes(p.identity));
          return connection && participants.length
            ? { participants, room: connection.livekitRoom }
            : null;
        }),
        distinctUntilChanged(participantSourcesEqual),
      ),
    );
    source$.pipe(memberScope.bind()).subscribe((source) => {
      const transportString = locator$.value
        ? JSON.stringify(locator$.value.transport)
        : "no transport";
      if (source)
        logger.info(
          `${member.rtcBackendIdentity}: ${source.participants.length} LiveKit participant(s) matched (${source.participants.map((p) => p.sid).join(", ")}) on ${transportString}`,
        );
      else
        logger.info(
          `${member.rtcBackendIdentity}: LiveKit participant missing on ${transportString}`,
        );
    });
    const connection$ = memberScope.behavior(
      combineLatest([locator$, backendConnections$]).pipe(
        map(
          ([locator, entries]) => locator && entries.get(transportKey(locator)),
        ),
        distinctUntilChanged(),
      ),
    );
    return {
      media: createLivekitMemberMedia(memberScope, source$, encryptionSystem),
      connection$,
    };
  };

  const connections$ = scope.behavior<BackendConnection[]>(
    backendConnections$.pipe(map((entries) => [...entries.values()])),
  );

  const localMediaConnection$ = scope.behavior(
    combineLatest([
      localTransport$,
      backendConnections$,
      localPreparation$,
    ]).pipe(
      map(
        ([local, entries, preparation]) =>
          (local && entries.get(transportKey(local))) ?? preparation,
      ),
      distinctUntilChanged(),
    ),
  );

  const { data$, sendData } = createDataChannel$({
    scope,
    connectionMap$,
    connection$: localMedia_.connection$,
  });

  return {
    transportTypes: ["m.livekit", "livekit"],
    prepareLocalTransport,
    delegateDelayedLeave: delegateLeave,
    local: { ...localMedia_, mediaConnection$: localMediaConnection$ },
    mediaFor,
    connections$,
    setAudioOutputDeviceId: localMedia_.setAudioOutputDeviceId,
    setReceiveVideo: (receive) => receiveVideo$.next(receive),
    sendData,
    data$,
  };
}

/** Where to reach a member's transport; undefined for one that is not LiveKit's. */
function locatorOf(
  transport: Transport | undefined,
  userId: string,
): TransportLocator | undefined {
  return isUnstableLivekitTransport(transport)
    ? { transport, serverName: serverNameOfTransport(transport, userId) }
    : undefined;
}

/**
 * One transport in use as the backend reports it: `Preparing` or the error
 * while its token is not in hand, then the state of the connection its token
 * led to, which other transports may share.
 */
function backendConnection$(
  resolution: TransportResolution,
  connection: Connection | null,
): Observable<BackendConnection & TransportLocator> {
  const { locator, state: resolutionState } = resolution;
  const state$: Observable<MediaConnectionState | Error> =
    resolutionState.state === "resolving"
      ? of(MediaConnectionState.Preparing)
      : resolutionState.state === "error"
        ? of(resolutionState.error)
        : (connection?.state$.pipe(map(toMediaConnectionState)) ??
          of(MediaConnectionState.Initialized));
  return state$.pipe(
    map((state) => ({
      ...locator,
      state,
      resolved: convertToApiResolvedTransport(resolution, connection?.config),
    })),
  );
}

function sameEntry(a: BackendConnection, b: BackendConnection): boolean {
  return (
    a.transport === b.transport &&
    a.serverName === b.serverName &&
    a.state === b.state &&
    a.resolved === b.resolved
  );
}

export interface TransportRegistry {
  /** Keeps a member's transport registered for as long as its scope lives. */
  follow(
    scope: ObservableScope,
    locator$: Behavior<TransportLocator | undefined>,
  ): void;
  /** Every transport some member is on, for the connection map. */
  transports$: Behavior<Epoch<TransportLocator[]>>;
}

/**
 * The remote transports to connect to, counted per member so that a transport
 * stays while any member names it. A release after the scope has ended only
 * touches the map, so it is safe in any order of teardown.
 */
export function createTransportRegistry(
  scope: ObservableScope,
): TransportRegistry {
  const counts = new Map<
    string,
    { locator: TransportLocator; count: number }
  >();
  const transports = new BehaviorSubject<TransportLocator[]>([]);
  const publish = (): void =>
    transports.next([...counts.values()].map(({ locator }) => locator));

  const register = (locator: TransportLocator): (() => void) => {
    const key = transportKey(locator);
    const entry = counts.get(key) ?? { locator, count: 0 };
    entry.count++;
    if (entry.count === 1) {
      counts.set(key, entry);
      publish();
    }
    return () => {
      if (--entry.count > 0) return;
      counts.delete(key);
      publish();
    };
  };

  return {
    follow: (memberScope, locator$) => {
      let release: (() => void) | undefined;
      locator$.pipe(memberScope.bind()).subscribe((locator) => {
        release?.();
        release = locator && register(locator);
      });
      memberScope.onEnd(() => release?.());
    },
    transports$: scope.behavior(transports.pipe(trackEpoch())),
  };
}

/**
 * Whether a service can take over restarting the delayed leave. The endpoint
 * is hit without credentials and read for a 404, not retried: many servers
 * predate the endpoint altogether and answer with a CORS failure that a retry
 * loop would only repeat.
 */
export async function supportsDelegation(
  url: string,
  serviceName: string,
  logger: Logger,
): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "POST" });
    const supported = res.status !== 404;
    logger.info(
      `${serviceName} ${supported ? "supports" : "does not support"} delegation`,
    );
    return supported;
  } catch (e) {
    logger.warn(
      `Failed to determine whether ${serviceName} supports delegation, assuming no support`,
      e,
    );
    return false;
  }
}
