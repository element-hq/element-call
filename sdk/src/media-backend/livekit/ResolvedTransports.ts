/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Logger } from "matrix-js-sdk/lib/logger";
import { type CallMembershipIdentityParts } from "matrix-js-sdk/lib/matrixrtc/EncryptionManager";
import { BehaviorSubject, combineLatest, map, of, switchMap } from "rxjs";

import { type ResolvedTransport } from "../../api";
import { type MatrixRTCError, toMatrixRTCError } from "../../errors";
import { type Behavior } from "../../reactive/Behavior";
import { generateItemsWithEpoch } from "../../reactive/observable";
import { Epoch, type ObservableScope } from "../../reactive/ObservableScope";
import {
  chooseAuthFlow,
  type ClientGetTokenParts,
  type ClientOpenIDParts,
  getSFUConfig,
  type SFUConfig,
  type SfuRoomKey,
  type TransportLocator,
} from "./auth";
import { sfuRoomKey } from "./auth/types";

/**
 * Identifies a transport as members advertise it: two members name the same
 * one only where the transport and the homeserver it belongs to are the same.
 *
 * Note that this is *not* what decides which transports share a connection:
 * that is only known from the tokens, see `sfuRoomKey`.
 */
export function transportKey({
  transport,
  serverName,
}: TransportLocator): string {
  return JSON.stringify([
    "url" in transport ? transport.url : null,
    "livekit_service_url" in transport ? transport.livekit_service_url : null,
    serverName,
  ]);
}

/** How far the token request for a transport got. */
export type TransportResolutionState =
  /** The SFU token is being fetched. */
  | { state: "resolving" }
  /** The token is in hand, and with it the LiveKit room the transport leads to. */
  | { state: "resolved"; config: SFUConfig; key: SfuRoomKey }
  | { state: "error"; error: MatrixRTCError };

/** One advertised transport and the token it resolved to, at one moment. */
export interface TransportResolution {
  locator: TransportLocator;
  /** Whether this is the transport we publish on, whose token lets us. */
  local: boolean;
  state: TransportResolutionState;
}

const apiResolvedTransports = new WeakMap<SFUConfig, ResolvedTransport>();

/**
 * What a transport resolved to as the SDK's API reports it; undefined until
 * its token is in hand. The one place a resolution becomes the public type,
 * and the same object for as long as the token is the same, so that a host
 * can tell a new fetch by identity.
 *
 * @param inUse - The token the connection the transport leads to was made
 * with, where that is another transport's: it is the one to report.
 */
export function convertToApiResolvedTransport(
  { state }: TransportResolution,
  inUse?: SFUConfig,
): ResolvedTransport | undefined {
  if (state.state !== "resolved") return undefined;
  const config = inUse ?? state.config;
  let resolved = apiResolvedTransports.get(config);
  if (resolved === undefined) {
    resolved = {
      type: "livekit",
      url: config.url,
      token: config.jwt,
      roomAlias: config.livekitAlias,
      identity: config.livekitIdentity,
    };
    apiResolvedTransports.set(config, resolved);
  }
  return resolved;
}

/** The transports in use at one moment, each with how far its token request got. */
export class ResolvedTransportMap {
  private readonly entries: Map<string, TransportResolution>;

  /**
   * @param local - The transport we publish on; always resolved.
   */
  public constructor(
    public readonly local: TransportResolution,
    remote: TransportResolution[],
  ) {
    this.entries = new Map(
      [local, ...remote].map((entry) => [transportKey(entry.locator), entry]),
    );
  }

  public all(): TransportResolution[] {
    return [...this.entries.values()];
  }

  /** The entry a transport shares, or `null` where no token was asked for it. */
  public forTransport(locator: TransportLocator): TransportResolution | null {
    return this.entries.get(transportKey(locator)) ?? null;
  }
}

/** The transport we publish on, with the token fetched for it before anything else. */
export interface LocalResolvedTransport extends TransportLocator {
  /**
   * Whether a transport naming both a `url` and a `livekit_service_url` is
   * reached through the client-server API.
   */
  csApiUsable: boolean;
  /** The token we publish with. */
  config: SFUConfig;
}

interface Props {
  scope: ObservableScope;
  local: LocalResolvedTransport;
  /** Every transport some member is on. */
  remoteTransports$: Behavior<Epoch<TransportLocator[]>>;
  /** The Matrix client, for the token exchange. */
  client: ClientGetTokenParts & ClientOpenIDParts;
  ownMembershipIdentity: CallMembershipIdentityParts;
  /** The Matrix room the session is in. */
  roomId: string;
  /** The MatrixRTC slot the session is in. */
  slotId: string;
  logger: Logger;
}

/**
 * One token per transport in use by one or more session members. The local
 * transport comes resolved; every other one gets a subscriber token request
 * of its own, which starts when the transport is first named and is dropped
 * with the last member naming it. Nothing connects here.
 */
export function createResolvedTransportMap$({
  scope,
  local,
  remoteTransports$,
  client,
  ownMembershipIdentity,
  roomId,
  slotId,
  logger: parentLogger,
}: Props): Behavior<Epoch<ResolvedTransportMap>> {
  const logger = parentLogger.getChild("[ResolvedTransports]");
  const { csApiUsable, config, ...localLocator } = local;
  const localKey = transportKey(localLocator);
  const localResolution: TransportResolution = {
    locator: localLocator,
    local: true,
    state: { state: "resolved", config, key: sfuRoomKey(config) },
  };

  const requests$ = scope.behavior(
    remoteTransports$.pipe(
      generateItemsWithEpoch(
        "ResolvedTransports requests$",
        function* (remote) {
          // A member on our own transport shares the token we publish with
          const seen = new Set([localKey]);
          for (const locator of remote) {
            const key = transportKey(locator);
            if (seen.has(key)) continue;
            seen.add(key);
            yield { keys: [key], data: locator };
          }
        },
        (requestScope, locator$) => {
          const locator = locator$.value;
          const state$ = new BehaviorSubject<TransportResolutionState>({
            state: "resolving",
          });
          let ended = false;
          requestScope.onEnd(() => (ended = true));
          getSFUConfig({
            client,
            membership: ownMembershipIdentity,
            role: "subscriber",
            flow: chooseAuthFlow(locator.transport, csApiUsable),
            serverName: locator.serverName,
            roomId,
            slotId,
            logger,
          }).then(
            (config) => {
              if (ended) return;
              logger.debug(
                `${transportKey(locator)} resolved to ${config.url}, room ${config.livekitAlias}`,
              );
              state$.next({
                state: "resolved",
                config,
                key: sfuRoomKey(config),
              });
            },
            (e: unknown) => {
              if (ended) return;
              logger.warn(`Failed to resolve ${transportKey(locator)}:`, e);
              state$.next({ state: "error", error: toMatrixRTCError(e) });
            },
          );
          return { locator, state$ };
        },
      ),
    ),
  );

  return scope.behavior(
    requests$.pipe(
      switchMap(({ value: requests, epoch }) => {
        if (requests.length === 0)
          return of(
            new Epoch(new ResolvedTransportMap(localResolution, []), epoch),
          );
        return combineLatest(
          requests.map(({ locator, state$ }) =>
            state$.pipe(
              map((state): TransportResolution => ({
                locator,
                local: false,
                state,
              })),
            ),
          ),
          (...remote) =>
            new Epoch(new ResolvedTransportMap(localResolution, remote), epoch),
        );
      }),
    ),
  );
}
