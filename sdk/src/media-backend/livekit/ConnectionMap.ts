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
import { chooseAuthFlow, type SFUConfig, type TransportLocator } from "./auth";
import { type Connection } from "./Connection";
import { type ConnectionFactory } from "./ConnectionFactory";

// Branded, so that only values returned by `connectionKey` can be used as keys
type ConnectionKey = string & { __connectionKey: true };

/**
 * Converts a {@link TransportLocator} to a key suitable for identifying it in a
 * map of connections.
 *
 * @param csApiUsable - Whether the map the key is for uses the client-server API
 * where a transport leaves the choice.
 *
 * Note that we deliberately don't use `TransportLocatorWithCsSupport` to infer
 * `csApiUsable`. That setting would be transport-specific. Instead, `csApiUsable`
 * is passed in from the connection map's own setting, fixed at creation time.
 */
function connectionKey(
  { transport, serverName }: TransportLocator,
  csApiUsable: boolean,
): ConnectionKey {
  // Base the key on the auth flow we would use, so that we never create two
  // connections that share the same auth details. (That would be bad, as we
  // might then try to connect to the same SFU twice with the same participant
  // ID, resulting in only one working connection.)
  const flow = chooseAuthFlow(transport, csApiUsable);
  // Serialize the fields in a consistent order
  return JSON.stringify([
    flow.kind,
    // With the CS API flow, we additionally need to distinguish server names
    ...(flow.kind === "csApi" ? [flow.url, serverName] : [flow.serviceUrl]),
  ]) as ConnectionKey;
}

/** The transport we publish on, with what is fixed for its connection map. */
export interface TransportLocatorWithCsSupport extends TransportLocator {
  /**
   * Whether a transport naming both a `url` and a `livekit_service_url` is
   * reached through the client-server API.
   */
  csApiUsable: boolean;
  /** The token we publish with, fetched before the map exists. */
  config: SFUConfig;
}

/** The connections at one moment, with the remote participants seen on each. */
export class ConnectionMap {
  private readonly map = new Map<
    ConnectionKey,
    { connection: Connection; participants: RemoteParticipant[] }
  >();

  /**
   * @param csApiUsable - What the connections were keyed with.
   */
  public constructor(
    private readonly csApiUsable: boolean,
    private readonly logger?: Logger,
  ) {}

  public add(connection: Connection, participants: RemoteParticipant[]): void {
    const key = connectionKey(connection, this.csApiUsable);
    const existing = this.map.get(key);
    if (!existing) {
      this.map.set(key, { connection, participants });
    } else {
      // Transports are deduplicated by key upstream, so this should never
      // happen; if it does, members may be matched against the wrong room.
      this.logger?.warn(
        `Merging participants from a second connection to ${key}: existing [${existing.participants.map((p) => p.identity).join(", ")}], adding [${participants.map((p) => p.identity).join(", ")}]`,
      );
      existing.participants.push(...participants);
    }
  }

  public getConnections(): Connection[] {
    return Array.from(this.map.values()).map(({ connection }) => connection);
  }

  /** The connection we publish on or `null` if no publishing connection exists in the map. */
  public getPublisherConnection(): Connection | null {
    return (
      this.getConnections().find(({ role }) => role === "publisher") ?? null
    );
  }

  public getConnectionForTransport(
    transport: TransportLocator,
  ): Connection | null {
    const key = connectionKey(transport, this.csApiUsable);
    return this.map.get(key)?.connection ?? null;
  }

  public getParticipantsForTransport(
    transport: TransportLocator,
  ): RemoteParticipant[] {
    const key = connectionKey(transport, this.csApiUsable);
    return this.map.get(key)?.participants ?? [];
  }
}

interface Props {
  scope: ObservableScope;
  connectionFactory: ConnectionFactory;
  /** The transport we publish on; the one connection with the publisher role. */
  localTransport: TransportLocatorWithCsSupport;
  /** Every transport some member is on, deduplicated against the local one. */
  remoteTransports$: Behavior<Epoch<TransportLocator[]>>;
  logger: Logger;
  ownMembershipIdentity: CallMembershipIdentityParts;
}

/**
 * One connection per transport in use by one or more session members, with
 * the remote participants each one sees. The connections start as they are
 * created and stop as their transport drops out of the list.
 */
export function createConnectionMap$({
  scope,
  connectionFactory,
  localTransport,
  remoteTransports$,
  logger: parentLogger,
  ownMembershipIdentity,
}: Props): Behavior<Epoch<ConnectionMap>> {
  const logger = parentLogger.getChild("[ConnectionMap]");
  const { csApiUsable } = localTransport;

  const transportsByKey$ = scope.behavior(
    remoteTransports$.pipe(
      mapEpoch(
        (remote) =>
          // The last locator wins a key, so the local one goes last
          new Map(
            [...remote, localTransport].map((transport) => [
              connectionKey(transport, csApiUsable),
              transport,
            ]),
          ),
      ),
      tap(({ value }) =>
        logger.debug("transportsByKey$ = ", [...value.values()]),
      ),
    ),
  );

  const localTransportKey = connectionKey(localTransport, csApiUsable);
  const connections$ = scope.behavior(
    transportsByKey$.pipe(
      generateItemsWithEpoch(
        "ConnectionMap connections$",
        // The locator is an object, so a stable key stands in for it
        (byKey) => Array.from(byKey, ([key, data]) => ({ keys: [key], data })),
        (scope, locator$, key) => {
          const { transport, serverName } = locator$.value;
          const connection = connectionFactory.createConnection(
            scope,
            key === localTransportKey ? "publisher" : "subscriber",
            transport,
            serverName,
            chooseAuthFlow(transport, csApiUsable),
            ownMembershipIdentity,
            logger,
            key === localTransportKey ? localTransport.config : undefined,
          );
          // The state carries the progress, errors included
          void connection.start();
          return connection;
        },
      ),
    ),
  );

  return scope.behavior(
    connections$.pipe(
      switchMap(({ value: connections, epoch }) => {
        if (connections.length === 0)
          return of(new Epoch(new ConnectionMap(csApiUsable), epoch));
        return combineLatest(
          connections.map((connection) =>
            connection.remoteParticipants$.pipe(
              map((participants) => ({ connection, participants })),
            ),
          ),
          (...list) => {
            const map = new ConnectionMap(csApiUsable, logger);
            for (const item of list)
              map.add(item.connection, item.participants);
            return new Epoch(map, epoch);
          },
        );
      }),
    ),
  );
}
