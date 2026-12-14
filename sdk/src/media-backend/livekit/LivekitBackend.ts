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
  type Observable,
  of,
  switchMap,
  throwIfEmpty,
} from "rxjs";

import { type ResolvedTransport, type RTCMember } from "../../api";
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
  type BackendConnection,
  MediaConnectionState,
  type MediaBackend,
  type MediaBackendContext,
  type TransportCapabilities,
} from "../api";
import {
  delegateDelayedLeave,
  type SFUConfig,
  type TransportLocator,
} from "./auth";
import { LivekitConnectionFactory } from "./ConnectionFactory";
import { ConnectionMap, createConnectionMap$ } from "./ConnectionMap";
import { ConnectionSlots } from "./ConnectionSlots";
import { toMediaConnectionState } from "./connectionState";
import { createDataChannel$ } from "./DataChannel";
import { createKeyProvider } from "./KeyProvider";
import {
  createLivekitMemberMedia,
  participantSourcesEqual,
} from "./LivekitMemberMedia";
import { createLivekitLocalMedia } from "./LocalMedia";
import { type TransportResolution } from "./TransportResolution";
import {
  createTransportResolutions$,
  type ResolutionSnapshot,
  type TransportLocatorWithCsSupport,
  TransportResolutions,
} from "./TransportResolutions";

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
 * MatrixRTC media over LiveKit SFUs, in two steps: a token per transport,
 * fetched for our role through the homeserver or the transport's JWT service,
 * then one room per SFU room and identity the tokens lead to. The one our own token leads
 * to is published on, every other one subscribed to.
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
  // The MSC defines no unstable feature flag. If the transport names a
  // JWT service too, start over without the CS API.
  const onCsApiMissing = (): void => {
    const local = localTransport$.value;
    if (local?.csApiUsable && "livekit_service_url" in local.transport)
      localTransport$.next({ ...local, csApiUsable: false });
  };
  const connectionFactory = new LivekitConnectionFactory(
    publish,
    audioOutputDeviceId$,
    keyProvider,
    mediaQuality,
  );

  // Outlives the maps: a connection the SFU evicted stays remembered, and a
  // new map's connections wait for the old map's to close
  const slots = new ConnectionSlots();

  // New token requests and a new map, in a scope of their own, whenever the
  // local transport changes: which request is the publisher's is fixed for
  // their life, as is whether the client-server API is usable
  const connectionMap$ = scope.behavior<Epoch<ConnectionMap>>(
    mapScoped(scope, localTransport$, (mapScope, localTransport) =>
      createConnectionMap$({
        scope: mapScope,
        connectionFactory,
        resolutions$: createTransportResolutions$({
          scope: mapScope,
          localTransport,
          remoteTransports$: transports.transports$,
          client,
          ownMembershipIdentity,
          roomId,
          slotId,
          onCsApiMissing,
          logger,
        }),
        slots,
        logger,
      }),
    ).pipe(
      switchMap(
        (map$) =>
          map$ ??
          // Nothing is looked up without requests, so how they are keyed is moot.
          of(new Epoch(new ConnectionMap(new TransportResolutions(true, [])))),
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
   * this creates the token requests and the connection map, which lets
   * subscribing connections start, too.
   *
   * Resolves once the token for the local transport is in hand and reports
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
    // The membership is only sent once we hold the token to publish with, so
    // that the LiveKit room exists before anyone subscribes to it: a
    // subscriber lacks the permission to create it and would fail without
    // retrying. The connection is not waited for: it may itself be waiting
    // for another member's connection to the same room to close.
    const { flow } = await locallyResolved(scope, connectionMap$);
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
    const local = connectionMap$.value.value.resolutions.getLocal();
    if (local === null)
      throw new MatrixRTCError("No local transport to delegate the leave to");
    await delegateDelayedLeave({
      client,
      membership: ownMembershipIdentity,
      flow: local.resolution.flow,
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
  ): MemberMedia => {
    const { backendIdentities } = member;
    const locator$ = memberScope.behavior(
      member.transport$.pipe(
        map((transport): TransportLocator | undefined => {
          const raw = transport?.raw;
          return isUnstableLivekitTransport(raw)
            ? {
                transport: raw,
                serverName: serverNameOfTransport(raw, member.userId),
              }
            : undefined;
        }),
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
    return createLivekitMemberMedia(memberScope, source$, encryptionSystem);
  };

  const connections$ = scope.behavior<BackendConnection[]>(
    connectionMap$.pipe(
      switchMap(({ value: connections }) => {
        const resolutions = connections.resolutions.getAll();
        if (resolutions.length === 0) return of([]);
        return combineLatest(
          resolutions.map((resolution) =>
            backendConnection$(resolution, connections),
          ),
        );
      }),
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
    local: localMedia_,
    mediaFor,
    connections$,
    setAudioOutputDeviceId: localMedia_.setAudioOutputDeviceId,
    sendData,
    data$,
  };
}

/**
 * Resolves with the token request for the local transport once its token is
 * in hand; rejects with its error otherwise, or once the scope ends. A request
 * replaced along with its map is not waited for any longer.
 */
async function locallyResolved(
  scope: ObservableScope,
  connectionMap$: Behavior<Epoch<ConnectionMap>>,
): Promise<TransportResolution> {
  const { resolution, state } = await firstValueFrom(
    connectionMap$.pipe(
      map(({ value }) => value.resolutions.getLocal()),
      filter(
        (local): local is ResolutionSnapshot =>
          local !== null && local.state.state !== "resolving",
      ),
      scope.bind(),
      throwIfEmpty(
        () =>
          new MatrixRTCError(
            "The backend stopped before the local transport was resolved",
          ),
      ),
    ),
  );
  if (state.state === "error") throw state.error;
  return resolution;
}

/** A transport's entry for diagnostics: its own token request, then the connection the token led to and what that connected with. */
function backendConnection$(
  { resolution, state }: ResolutionSnapshot,
  connections: ConnectionMap,
): Observable<BackendConnection> {
  const { transport } = resolution.locator;
  if (state.state === "error")
    return of({ transport, state: state.error, resolved: undefined });
  const connection =
    state.state === "resolved" ? connections.getConnection(state.key) : null;
  if (state.state !== "resolved" || connection === null)
    return of({
      transport,
      state: MediaConnectionState.Preparing,
      resolved: undefined,
    });
  return connection.state$.pipe(
    map((connectionState): BackendConnection => ({
      transport,
      state: toMediaConnectionState(connectionState),
      resolved:
        connectionState.state === "stopped" || connectionState.state === "error"
          ? undefined
          : resolvedTransport(connection.config),
    })),
  );
}

const resolvedTransports = new WeakMap<SFUConfig, ResolvedTransport>();

/** One object per fetch, so that a change of state does not read as a change of what was fetched. */
function resolvedTransport(config: SFUConfig): ResolvedTransport {
  let resolved = resolvedTransports.get(config);
  if (resolved === undefined) {
    resolved = {
      type: "livekit",
      url: config.url,
      token: config.jwt,
      roomAlias: config.livekitAlias,
      identity: config.livekitIdentity,
    };
    resolvedTransports.set(config, resolved);
  }
  return resolved;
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
