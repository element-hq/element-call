/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Logger } from "matrix-js-sdk/lib/logger";
import { type CallMembershipIdentityParts } from "matrix-js-sdk/lib/matrixrtc/EncryptionManager";
import { combineLatest, map, switchMap, tap } from "rxjs";

import { type Behavior } from "../../reactive/Behavior";
import { generateItemsWithEpoch } from "../../reactive/observable";
import {
  Epoch,
  mapEpoch,
  type ObservableScope,
} from "../../reactive/ObservableScope";
import {
  chooseAuthFlow,
  type ClientGetTokenParts,
  type ClientOpenIDParts,
  type TransportLocator,
} from "./auth";
import {
  createTransportResolution,
  type ResolutionState,
  type TransportResolution,
} from "./TransportResolution";

/** The transport we publish on, with what is fixed for its token requests. */
export interface TransportLocatorWithCsSupport extends TransportLocator {
  /**
   * Whether a transport naming both a `url` and a `livekit_service_url` is
   * reached through the client-server API.
   */
  csApiUsable: boolean;
}

interface Props {
  scope: ObservableScope;
  /** The transport we publish on; its token is the one requested as a publisher. */
  localTransport: TransportLocatorWithCsSupport;
  /** Every transport some member is on, deduplicated against the local one. */
  remoteTransports$: Behavior<Epoch<TransportLocator[]>>;
  /** The Matrix client, for the token exchange. */
  client: ClientGetTokenParts & ClientOpenIDParts;
  ownMembershipIdentity: CallMembershipIdentityParts;
  /** The Matrix room the session is in. */
  roomId: string;
  /** The MatrixRTC slot the session is in. */
  slotId: string;
  /**
   * Called when the client-server API flow finds the API missing while
   * authenticating us as a publisher.
   */
  onCsApiMissing: () => void;
  logger: Logger;
}

/**
 * One token request per transport in use by one or more session members, each
 * with how far it got. A request starts when its transport is first named and
 * is dropped with the last transport that shares it. Nothing connects here.
 */
export function createTransportResolutions$({
  scope,
  localTransport,
  remoteTransports$,
  client,
  ownMembershipIdentity,
  roomId,
  slotId,
  onCsApiMissing,
  logger: parentLogger,
}: Props): Behavior<Epoch<TransportResolutions>> {
  const logger = parentLogger.getChild("[TransportResolutions]");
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
        "TransportResolutions resolutions$",
        // The locator is an object, so a stable key stands in for it
        (byKey) => Array.from(byKey, ([key, data]) => ({ keys: [key], data })),
        (scope, locator$, key) =>
          createTransportResolution(scope, {
            role: key === localTransportKey ? "publisher" : "subscriber",
            locator: locator$.value,
            flow: chooseAuthFlow(locator$.value.transport, csApiUsable),
            client,
            ownMembershipIdentity,
            roomId,
            slotId,
            onCsApiMissing,
            logger,
          }),
      ),
    ),
  );

  return scope.behavior(
    resolutions$.pipe(
      switchMap(({ value: resolutions, epoch }) =>
        combineLatest(
          resolutions.map((resolution) =>
            resolution.state$.pipe(map((state) => ({ resolution, state }))),
          ),
          (...snapshots) =>
            new Epoch(new TransportResolutions(csApiUsable, snapshots), epoch),
        ),
      ),
    ),
  );
}

/** A transport's token request at one moment. */
export interface ResolutionSnapshot {
  resolution: TransportResolution;
  state: ResolutionState;
}

/** The token requests at one moment, one per group of transports that share it. */
export class TransportResolutions {
  private readonly snapshots: Map<TokenRequestKey, ResolutionSnapshot>;

  /**
   * @param csApiUsable - What the token requests were keyed with.
   */
  public constructor(
    private readonly csApiUsable: boolean,
    snapshots: ResolutionSnapshot[],
  ) {
    this.snapshots = new Map(
      snapshots.map((snapshot) => [
        tokenRequestKey(snapshot.resolution.locator, csApiUsable),
        snapshot,
      ]),
    );
  }

  public getAll(): ResolutionSnapshot[] {
    return [...this.snapshots.values()];
  }

  /** The token request for the transport we publish on, or `null` where there is none. */
  public getLocal(): ResolutionSnapshot | null {
    return (
      this.getAll().find(({ resolution }) => resolution.role === "publisher") ??
      null
    );
  }

  /** The token request a transport shares, or `null` where no token was asked for it. */
  public forTransport(transport: TransportLocator): ResolutionSnapshot | null {
    return (
      this.snapshots.get(tokenRequestKey(transport, this.csApiUsable)) ?? null
    );
  }
}

// Branded, so that only values returned by `tokenRequestKey` can be used as keys
type TokenRequestKey = string & { __tokenRequestKey: true };

/**
 * Converts a {@link TransportLocator} to a key identifying the token request
 * it leads to: transports with the same key would send the very same request,
 * so they share one. Which connection a transport leads to is only known from
 * the token, see `resolvedKey`.
 *
 * @param csApiUsable - Whether the requests the key is for use the
 * client-server API where a transport leaves the choice.
 *
 * Note that we deliberately don't use `TransportLocatorWithCsSupport` to infer
 * `csApiUsable`. That setting would be transport-specific. Instead, `csApiUsable`
 * is passed in from the local transport's setting, fixed at creation time.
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
