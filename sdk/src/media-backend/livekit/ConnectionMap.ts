/*
Copyright 2025-2026 Element Creations Ltd.
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type RemoteParticipant } from "livekit-client";
import { type Logger } from "matrix-js-sdk/lib/logger";
import { combineLatest, of, switchMap } from "rxjs";

import { DuplicateIdentityError } from "../../errors";
import { type Behavior } from "../../reactive/Behavior";
import { generateItemsWithEpoch } from "../../reactive/observable";
import { Epoch, type ObservableScope } from "../../reactive/ObservableScope";
import { type SFUConfig, type SfuRoomKey, type TransportLocator } from "./auth";
import { type Connection } from "./Connection";
import { type ConnectionFactory } from "./ConnectionFactory";
import {
  type ResolvedTransportMap,
  type TransportResolution,
} from "./ResolvedTransports";

/** A connection with the remote participants seen on it. */
export interface ConnectionWithParticipants {
  connection: Connection;
  participants: RemoteParticipant[];
}

/**
 * The connections at one moment, with the remote participants seen on each,
 * and the resolved transports they were made from. A transport reaches its
 * connection only through its own token.
 */
export class ConnectionMap {
  private readonly connections: Map<SfuRoomKey, ConnectionWithParticipants>;

  /**
   * @param resolvedTransports - `null` while the local transport is not resolved,
   * when there is nothing to connect to yet.
   */
  public constructor(
    public readonly resolvedTransports: ResolvedTransportMap | null = null,
    connections: ConnectionWithParticipants[] = [],
  ) {
    this.connections = new Map(
      connections.map((entry) => [entry.connection.key, entry]),
    );
  }

  public getConnections(): Connection[] {
    return Array.from(
      this.connections.values(),
      ({ connection }) => connection,
    );
  }

  /** The connection we publish on, or `null` while there is none. */
  public getPublisherConnection(): Connection | null {
    const local = this.resolvedTransports?.local;
    return (local && this.forResolution(local)?.connection) ?? null;
  }

  public getConnectionForTransport(
    transport: TransportLocator,
  ): Connection | null {
    return this.forTransport(transport)?.connection ?? null;
  }

  public getParticipantsForTransport(
    transport: TransportLocator,
  ): RemoteParticipant[] {
    return this.forTransport(transport)?.participants ?? [];
  }

  // Never look a transport up by what its connection would look like: without
  // its own token, nothing says that a connection we hold is the one it leads to
  private forTransport(
    transport: TransportLocator,
  ): ConnectionWithParticipants | undefined {
    const resolution = this.resolvedTransports?.forTransport(transport);
    return resolution ? this.forResolution(resolution) : undefined;
  }

  private forResolution({
    state,
  }: TransportResolution): ConnectionWithParticipants | undefined {
    return state.state === "resolved"
      ? this.connections.get(state.key)
      : undefined;
  }
}

interface Props {
  scope: ObservableScope;
  connectionFactory: ConnectionFactory;
  /** The transports in use and the tokens they resolved to. */
  resolvedTransports$: Behavior<Epoch<ResolvedTransportMap>>;
  logger: Logger;
}

/**
 * One connection per LiveKit room the resolved transports lead to, with the
 * remote participants each connection sees. A connection starts when the
 * first token for its room arrives and stops when no transport leads to the
 * room any more.
 */
export function createConnectionMap$({
  scope,
  connectionFactory,
  resolvedTransports$,
  logger: parentLogger,
}: Props): Behavior<Epoch<ConnectionMap>> {
  const logger = parentLogger.getChild("[ConnectionMap]");
  // The rooms the SFU closed a connection of ours to for a duplicate
  // identity. They stay closed for as long as the map lives: joining again
  // would close whoever took our place in turn
  const evicted = new Set<SfuRoomKey>();
  // The last connection to each room, disconnecting or gone. The next one to
  // that room waits for it: a join of the old one that reaches the SFU after
  // the new one's would have the SFU close the new one for a duplicate identity
  const closing = new Map<SfuRoomKey, Promise<void>>();

  const connections$ = scope.behavior(
    resolvedTransports$.pipe(
      generateItemsWithEpoch(
        "ConnectionMap connections$",
        roomsToConnect,
        (scope, config$, key) => {
          // Read once: the transport the token was fetched for leaving must
          // not move the connection to another transport's token
          const connection = connectionFactory.createConnection(
            scope,
            config$.value,
            logger,
          );
          if (evicted.has(key)) {
            connection.fail(new DuplicateIdentityError());
            return connection;
          }
          connection.state$.pipe(scope.bind()).subscribe((state) => {
            if (
              state.state === "error" &&
              state.error instanceof DuplicateIdentityError
            )
              evicted.add(key);
          });
          let ended = false;
          scope.onEnd(() => {
            ended = true;
            closing.set(
              key,
              connection.stop().catch(() => {}),
            );
          });
          const start = (): void => {
            // The state carries the progress, errors included
            if (!ended) connection.start().catch(() => {});
          };
          const predecessor = closing.get(key);
          if (predecessor) void predecessor.then(start);
          else start();
          return connection;
        },
      ),
    ),
  );

  return scope.behavior(
    connections$.pipe(
      switchMap(({ value: connections, epoch }) => {
        // Current: `connections$` emits from within the emission of the
        // resolved transports it is derived from
        const resolvedTransports = resolvedTransports$.value.value;
        const snapshot = (
          participants: RemoteParticipant[][],
        ): Epoch<ConnectionMap> =>
          new Epoch(
            new ConnectionMap(
              resolvedTransports,
              connections.map((connection, i) => ({
                connection,
                participants: participants[i],
              })),
            ),
            epoch,
          );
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
 * One connection per LiveKit room that a token leads to. Where several tokens
 * lead to one room, the first one's is used: the local transport is listed
 * first, so the room we publish in is always joined with our own token, the
 * only one sure to let us publish.
 */
function roomsToConnect(
  resolvedTransports: ResolvedTransportMap,
): { keys: [SfuRoomKey]; data: SFUConfig }[] {
  const rooms = new Map<SfuRoomKey, SFUConfig>();
  for (const { state } of resolvedTransports.all())
    if (state.state === "resolved" && !rooms.has(state.key))
      rooms.set(state.key, state.config);
  return Array.from(rooms, ([key, data]) => ({ keys: [key], data }));
}
