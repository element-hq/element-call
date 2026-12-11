/*
Copyright 2025-2026 Element Creations Ltd.
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type RemoteParticipant } from "livekit-client";
import { type Logger } from "matrix-js-sdk/lib/logger";
import { type CallMembershipIdentityParts } from "matrix-js-sdk/lib/matrixrtc/EncryptionManager";
import { combineLatest, map, of, switchMap, tap } from "rxjs";

import { type Behavior } from "../../reactive/Behavior";
import { generateItemsWithEpoch } from "../../reactive/observable";
import {
  Epoch,
  mapEpoch,
  type ObservableScope,
} from "../../reactive/ObservableScope";
import {
  chooseAuthFlow,
  type ConnectionRole,
  type ResolvedKey,
  type SFUConfig,
  type TransportLocator,
} from "./auth";
import { type Connection } from "./Connection";
import { type ConnectionFactory } from "./ConnectionFactory";
import { type ConnectionSlots } from "./ConnectionSlots";
import {
  type ResolutionState,
  type TransportResolution,
} from "./TransportResolution";

// Branded, so that only values returned by `tokenRequestKey` can be used as keys
type TokenRequestKey = string & { __tokenRequestKey: true };

/**
 * Converts a {@link TransportLocator} to a key identifying the token request
 * it leads to: transports with the same key would send the very same request,
 * so they share one. Which connection a transport leads to is only known from
 * the token, see `resolvedKey`.
 *
 * @param csApiUsable - Whether the map the key is for uses the client-server API
 * where a transport leaves the choice.
 *
 * Note that we deliberately don't use `TransportLocatorWithCsSupport` to infer
 * `csApiUsable`. That setting would be transport-specific. Instead, `csApiUsable`
 * is passed in from the connection map's own setting, fixed at creation time.
 */
function tokenRequestKey(
  { transport, serverName }: TransportLocator,
  csApiUsable: boolean,
): TokenRequestKey {
  const flow = chooseAuthFlow(transport, csApiUsable);
  // Serialize the fields in a consistent order
  return JSON.stringify([
    flow.kind,
    // With the CS API flow, we additionally need to distinguish server names
    ...(flow.kind === "csApi" ? [flow.url, serverName] : [flow.serviceUrl]),
  ]) as TokenRequestKey;
}

/** The transport we publish on, with what is fixed for its connection map. */
export interface TransportLocatorWithCsSupport extends TransportLocator {
  /**
   * Whether a transport naming both a `url` and a `livekit_service_url` is
   * reached through the client-server API.
   */
  csApiUsable: boolean;
}

/** A transport's token request at one moment. */
export interface ResolutionSnapshot {
  resolution: TransportResolution;
  state: ResolutionState;
}

/**
 * The token requests and the connections at one moment, with the remote
 * participants seen on each connection. A transport reaches its connection
 * only through its own token.
 */
export class ConnectionMap {
  private readonly resolutions = new Map<TokenRequestKey, ResolutionSnapshot>();
  private readonly connections = new Map<
    ResolvedKey,
    { connection: Connection; participants: RemoteParticipant[] }
  >();

  /**
   * @param csApiUsable - What the token requests were keyed with.
   */
  public constructor(private readonly csApiUsable: boolean) {}

  public addResolution(
    resolution: TransportResolution,
    state: ResolutionState,
  ): void {
    const key = tokenRequestKey(resolution.locator, this.csApiUsable);
    this.resolutions.set(key, { resolution, state });
  }

  public add(connection: Connection, participants: RemoteParticipant[]): void {
    this.connections.set(connection.key, { connection, participants });
  }

  /** Every token request, one per group of transports that share it. */
  public getResolutions(): ResolutionSnapshot[] {
    return [...this.resolutions.values()];
  }

  /** The token request for the transport we publish on, or `null` in a map without one. */
  public getLocalResolution(): ResolutionSnapshot | null {
    return (
      this.getResolutions().find(
        ({ resolution }) => resolution.role === "publisher",
      ) ?? null
    );
  }

  public getConnections(): Connection[] {
    return Array.from(
      this.connections.values(),
      ({ connection }) => connection,
    );
  }

  /** The connection we publish on or `null` if no publishing connection exists in the map. */
  public getPublisherConnection(): Connection | null {
    return (
      this.getConnections().find(({ role }) => role === "publisher") ?? null
    );
  }

  /** The connection a token led to, or `null` where there is none for it. */
  public getConnection(key: ResolvedKey): Connection | null {
    return this.connections.get(key)?.connection ?? null;
  }

  public getConnectionForTransport(
    transport: TransportLocator,
  ): Connection | null {
    return this.entryForTransport(transport)?.connection ?? null;
  }

  public getParticipantsForTransport(
    transport: TransportLocator,
  ): RemoteParticipant[] {
    return this.entryForTransport(transport)?.participants ?? [];
  }

  // Never look a transport up by what its connection would look like: without
  // its own token, nothing says that a connection we hold is the one it leads to
  private entryForTransport(
    transport: TransportLocator,
  ): { connection: Connection; participants: RemoteParticipant[] } | undefined {
    const key = tokenRequestKey(transport, this.csApiUsable);
    const state = this.resolutions.get(key)?.state;
    return state?.state === "resolved"
      ? this.connections.get(state.key)
      : undefined;
  }
}

interface Props {
  scope: ObservableScope;
  connectionFactory: ConnectionFactory;
  /** The transport we publish on; its token makes the one connection with the publisher role. */
  localTransport: TransportLocatorWithCsSupport;
  /** Every transport some member is on, deduplicated against the local one. */
  remoteTransports$: Behavior<Epoch<TransportLocator[]>>;
  /** The gate every connect passes; it outlives the map. */
  slots: ConnectionSlots;
  logger: Logger;
  ownMembershipIdentity: CallMembershipIdentityParts;
}

/**
 * One token request per transport in use by one or more session members, and
 * one connection per SFU room and identity the tokens lead to, with the
 * remote participants each connection sees. A connection starts when the
 * first token leading to it arrives and stops when no transport leads to it
 * any more.
 */
export function createConnectionMap$({
  scope,
  connectionFactory,
  localTransport,
  remoteTransports$,
  slots,
  logger: parentLogger,
  ownMembershipIdentity,
}: Props): Behavior<Epoch<ConnectionMap>> {
  const logger = parentLogger.getChild("[ConnectionMap]");
  const { csApiUsable, ...localLocator } = localTransport;

  const transportsByKey$ = scope.behavior(
    remoteTransports$.pipe(
      mapEpoch(
        (remote) =>
          // The last locator wins a key, so the local one goes last
          new Map(
            [...remote, localLocator].map((transport) => [
              tokenRequestKey(transport, csApiUsable),
              transport,
            ]),
          ),
      ),
      tap(({ value }) =>
        logger.debug("transportsByKey$ = ", [...value.values()]),
      ),
    ),
  );

  const localTransportKey = tokenRequestKey(localLocator, csApiUsable);
  const resolutions$ = scope.behavior(
    transportsByKey$.pipe(
      generateItemsWithEpoch(
        "ConnectionMap resolutions$",
        // The locator is an object, so a stable key stands in for it
        (byKey) => Array.from(byKey, ([key, data]) => ({ keys: [key], data })),
        (scope, locator$, key) =>
          connectionFactory.createResolution(
            scope,
            key === localTransportKey ? "publisher" : "subscriber",
            locator$.value,
            chooseAuthFlow(locator$.value.transport, csApiUsable),
            ownMembershipIdentity,
            logger,
          ),
      ),
    ),
  );

  const resolutionSnapshots$ = scope.behavior<Epoch<ResolutionSnapshot[]>>(
    resolutions$.pipe(
      switchMap(({ value: resolutions, epoch }) =>
        combineLatest(
          resolutions.map((resolution) =>
            resolution.state$.pipe(map((state) => ({ resolution, state }))),
          ),
          (...snapshots) => new Epoch(snapshots, epoch),
        ),
      ),
    ),
  );

  const connections$ = scope.behavior(
    resolutionSnapshots$.pipe(
      generateItemsWithEpoch(
        "ConnectionMap connections$",
        connectionsToHold,
        (scope, config$, _key, role) => {
          // Read once: a transport leaving must not move the connection to
          // another transport's token
          const connection = connectionFactory.createConnection(
            scope,
            role,
            config$.value,
            slots,
            logger,
          );
          // The state carries the progress, errors included
          connection.start().catch(() => {});
          return connection;
        },
      ),
    ),
  );

  return scope.behavior(
    connections$.pipe(
      switchMap(({ value: connections, epoch }) => {
        // Current: `connections$` emits from within the emission of the
        // snapshots it is derived from
        const resolutions = resolutionSnapshots$.value.value;
        const snapshot = (
          participants: RemoteParticipant[][],
        ): Epoch<ConnectionMap> => {
          const map = new ConnectionMap(csApiUsable);
          for (const { resolution, state } of resolutions)
            map.addResolution(resolution, state);
          connections.forEach((connection, i) =>
            map.add(connection, participants[i]),
          );
          return new Epoch(map, epoch);
        };
        if (connections.length === 0) return of(snapshot([]));
        return combineLatest(
          connections.map((connection) => connection.remoteParticipants$),
          (...participants) => snapshot(participants),
        );
      }),
    ),
  );
}

/**
 * One connection per SFU room and identity that a token leads to. A group of
 * tokens holding the one for the transport we publish on is a key of its own,
 * so that a connection first made for another member's transport is replaced
 * by one made with our token: only that one is sure to let us publish.
 */
function connectionsToHold(
  resolutions: ResolutionSnapshot[],
): { keys: readonly [ResolvedKey, ConnectionRole]; data: SFUConfig }[] {
  const groups = new Map<
    ResolvedKey,
    { role: ConnectionRole; config: SFUConfig }
  >();
  for (const { resolution, state } of resolutions) {
    if (state.state !== "resolved") continue;
    if (!groups.has(state.key) || resolution.role === "publisher")
      groups.set(state.key, { role: resolution.role, config: state.config });
  }
  return Array.from(groups, ([key, { role, config }]) => ({
    keys: [key, role] as const,
    data: config,
  }));
}
