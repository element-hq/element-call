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
  filter,
  firstValueFrom,
  map,
  NEVER,
  type Observable,
  of,
  shareReplay,
  switchMap,
} from "rxjs";

import {
  type BackendConnection,
  type ResolvedTransport,
  type RTCMember,
} from "../../api";
import { type MediaQuality } from "../../config";
import { MatrixRTCError } from "../../errors";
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
  type TransportCapabilities,
} from "../api";
import { delegateDelayedLeave, type TransportLocator } from "./auth";
import { type Connection } from "./Connection";
import {
  LivekitConnectionFactory,
  ResolvedConnection,
} from "./ConnectionFactory";
import {
  ConnectionMap,
  createConnectionMap$,
  type TransportLocatorWithCsSupport,
} from "./ConnectionMap";
import { mediaConnectionStates } from "./connectionState";
import { createDataChannel$ } from "./DataChannel";
import { createKeyProvider } from "./KeyProvider";
import {
  createLivekitMemberMedia,
  participantSourcesEqual,
} from "./LivekitMemberMedia";
import { createLivekitLocalMedia } from "./LocalMedia";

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
 * MatrixRTC media over LiveKit SFUs: one room per transport, the local one
 * published on, every remote one subscribed to, each authenticated for its
 * role through the homeserver or the transport's JWT service.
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
  const localTransport$ =
    new BehaviorSubject<TransportLocatorWithCsSupport | null>(null);
  const audioOutputDeviceId$ = new BehaviorSubject<string | undefined>(
    undefined,
  );
  const receiveVideo$ = new BehaviorSubject(true);
  const connectionFactory = new LivekitConnectionFactory(
    client,
    // The MSC defines no unstable feature flag. If the transport names a
    // JWT service too, start over without the CS API.
    () => {
      const local = localTransport$.value;
      if (local?.csApiUsable && "livekit_service_url" in local.transport)
        localTransport$.next({ ...local, csApiUsable: false });
    },
    roomId,
    slotId,
    publish,
    audioOutputDeviceId$,
    receiveVideo$,
    keyProvider,
    mediaQuality,
  );

  // A new map, in a scope of its own, whenever the local transport changes:
  // the publisher role sits on one connection, and which one is fixed per map,
  // as is whether the client-server API is usable
  const connectionMap$ = scope.behavior<Epoch<ConnectionMap>>(
    mapScoped(scope, localTransport$, (mapScope, localTransport) =>
      createConnectionMap$({
        scope: mapScope,
        connectionFactory,
        localTransport,
        remoteTransports$: transports.transports$,
        logger,
        ownMembershipIdentity,
      }),
    ).pipe(
      switchMap(
        // Nothing is looked up in an empty map, so how it is keyed is moot.
        (map$) => map$ ?? of(new Epoch(new ConnectionMap(true))),
      ),
    ),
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
   * Sets `localTransport$`, the transport we publish on. As a side effect,
   * this creates the connection map, which lets subscribing connections start,
   * too.
   *
   * Resolves once the publisher connection holds its token and reports
   * whether the service that issued it can take over the delayed leave.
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
    const locator: TransportLocator = { transport, serverName };
    // A homeserver with the client-server API advertises a `url`.
    localTransport$.next({ ...locator, csApiUsable: "url" in transport });
    // The membership is only sent once the publisher connection holds its
    // token, so that the LiveKit room exists before anyone subscribes to it:
    // a subscriber lacks the permission to create it and would fail without
    // retrying
    const { flow } = await authenticated(localMedia_.connection$);
    if (serverName !== ownServerName) {
      // Our homeserver only takes over leaves for its own SFUs
      logger.info(
        `Publishing on a remote SFU of ${serverName}, delegation is not possible`,
      );
      return { canDelegateDelayedLeave: false };
    }
    // Now that we are authenticated, check which flow was used so that we can
    // use the same flow for delegation.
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
    const connection = localMedia_.connection$.value;
    if (connection === null)
      throw new MatrixRTCError("No local transport to delegate the leave to");
    await delegateDelayedLeave({
      client,
      membership: ownMembershipIdentity,
      flow: connection.flow,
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
      combineLatest([locator$, connectionMap$]).pipe(
        switchMap(([locator, { value: connections }]) => {
          const connection =
            locator && connections.getConnectionForTransport(locator);
          return connection ? backendConnection$(connection) : of(undefined);
        }),
      ),
    );
    return {
      media: createLivekitMemberMedia(memberScope, source$, encryptionSystem),
      connection$,
    };
  };

  const connections$ = scope.behavior<BackendConnection[]>(
    connectionMap$.pipe(
      switchMap(({ value }) => {
        const connections = value.getConnections();
        if (connections.length === 0) return of([]);
        return combineLatest(connections.map(backendConnection$));
      }),
    ),
  );

  const localMediaConnection$ = scope.behavior(
    localMedia_.connection$.pipe(
      switchMap((connection) =>
        connection ? backendConnection$(connection) : of(undefined),
      ),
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

/** Resolves with the connection once it holds its token; rejects with its error otherwise. */
async function authenticated(
  connection$: Behavior<Connection | null>,
): Promise<Connection> {
  const { connection, state } = await firstValueFrom(
    connection$.pipe(
      switchMap(
        (connection) =>
          connection?.state$.pipe(map((state) => ({ connection, state }))) ??
          NEVER,
      ),
      filter(
        ({ state }) =>
          state.state === "authenticated" ||
          state.state === "error" ||
          state.state === "stopped",
      ),
    ),
  );
  if (state.state === "error") throw state.error;
  if (state.state === "stopped")
    throw new MatrixRTCError(
      "The local connection stopped before it was authenticated",
    );
  return connection;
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

const backendConnections = new WeakMap<
  Connection,
  Observable<BackendConnection>
>();

/**
 * A connection as the backend reports it. One stream per connection, so that
 * `connections$` and the members it carries hold the same object and a host
 * can tell by identity which entry is whose.
 */
function backendConnection$(
  connection: Connection,
): Observable<BackendConnection> {
  let shared$ = backendConnections.get(connection);
  if (shared$ === undefined) {
    const resolved$: Observable<ResolvedTransport | undefined> =
      connection instanceof ResolvedConnection
        ? connection.resolved$
        : of(undefined);
    shared$ = combineLatest([
      mediaConnectionStates(connection.state$),
      resolved$,
      connection.connectionQuality$,
    ]).pipe(
      map(([state, resolved, quality]): BackendConnection => ({
        transport: connection.transport,
        serverName: connection.serverName,
        state,
        resolved,
        quality,
      })),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    backendConnections.set(connection, shared$);
  }
  return shared$;
}

/**
 * The key used for a transport locator in the transport registry.
 *
 * Note that this is *not* the key used for folding locators into connections.
 */
function transportKey({ transport, serverName }: TransportLocator): string {
  return JSON.stringify([
    "url" in transport ? transport.url : null,
    "livekit_service_url" in transport ? transport.livekit_service_url : null,
    serverName,
  ]);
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
