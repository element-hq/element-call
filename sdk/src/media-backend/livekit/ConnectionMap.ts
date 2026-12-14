/*
Copyright 2025-2026 Element Creations Ltd.
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type RemoteParticipant } from "livekit-client";
import { type Logger } from "matrix-js-sdk/lib/logger";
import { combineLatest, of, switchMap } from "rxjs";

import { type Behavior } from "../../reactive/Behavior";
import { generateItemsWithEpoch } from "../../reactive/observable";
import { Epoch, type ObservableScope } from "../../reactive/ObservableScope";
import {
  type ConnectionRole,
  type ResolvedKey,
  type SFUConfig,
  type TransportLocator,
} from "./auth";
import { type Connection } from "./Connection";
import { type ConnectionFactory } from "./ConnectionFactory";
import { type ConnectionSlots } from "./ConnectionSlots";
import {
  type ResolutionSnapshot,
  type TransportResolutions,
} from "./TransportResolutions";

/**
 * The connections at one moment, with the remote participants seen on each,
 * and the token requests they were made from. A transport reaches its
 * connection only through its own token.
 */
export class ConnectionMap {
  private readonly connections = new Map<
    ResolvedKey,
    { connection: Connection; participants: RemoteParticipant[] }
  >();

  public constructor(public readonly resolutions: TransportResolutions) {}

  public add(connection: Connection, participants: RemoteParticipant[]): void {
    this.connections.set(connection.key, { connection, participants });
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
    const state = this.resolutions.forTransport(transport)?.state;
    return state?.state === "resolved"
      ? this.connections.get(state.key)
      : undefined;
  }
}

interface Props {
  scope: ObservableScope;
  connectionFactory: ConnectionFactory;
  /** The token requests; the publisher's token makes the one connection with the publisher role. */
  resolutions$: Behavior<Epoch<TransportResolutions>>;
  /** The gate every connect passes; it outlives the map. */
  slots: ConnectionSlots;
  logger: Logger;
}

/**
 * One connection per SFU room and identity the tokens lead to, with the
 * remote participants each connection sees. A connection starts when the
 * first token leading to it arrives and stops when no transport leads to it
 * any more.
 */
export function createConnectionMap$({
  scope,
  connectionFactory,
  resolutions$,
  slots,
  logger: parentLogger,
}: Props): Behavior<Epoch<ConnectionMap>> {
  const logger = parentLogger.getChild("[ConnectionMap]");

  const connections$ = scope.behavior(
    resolutions$.pipe(
      generateItemsWithEpoch(
        "ConnectionMap connections$",
        (resolutions) => connectionsToHold(resolutions.getAll()),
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
        // resolutions it is derived from
        const resolutions = resolutions$.value.value;
        const snapshot = (
          participants: RemoteParticipant[][],
        ): Epoch<ConnectionMap> => {
          const map = new ConnectionMap(resolutions);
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
