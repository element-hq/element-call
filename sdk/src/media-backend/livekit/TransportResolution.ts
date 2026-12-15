/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Logger } from "matrix-js-sdk/lib/logger";
import { type CallMembershipIdentityParts } from "matrix-js-sdk/lib/matrixrtc/EncryptionManager";
import { BehaviorSubject } from "rxjs";

import {
  MatrixRTCError,
  NoMatrix2AuthorizationService,
  UnknownRTCError,
} from "../../errors";
import { type Behavior } from "../../reactive/Behavior";
import { type ObservableScope } from "../../reactive/ObservableScope";
import {
  type AuthFlow,
  type ClientGetTokenParts,
  type ClientOpenIDParts,
  type ConnectionRole,
  getSFUConfig,
  type ResolvedKey,
  type SFUConfig,
  type TransportLocator,
} from "./auth";
import { resolvedKey } from "./auth/types";

export type ResolutionState =
  /** The SFU token is being fetched. */
  | { state: "resolving" }
  /** The token is in hand, and with it the connection the transport leads to. */
  | { state: "resolved"; config: SFUConfig; key: ResolvedKey }
  /** The resolution failed. */
  | { state: "error"; error: MatrixRTCError };

/** The token of one transport: which SFU room and identity it leads to, once fetched. */
export interface TransportResolution {
  /** Whether the token is for publishing on the transport or only subscribing to it. */
  readonly role: ConnectionRole;
  readonly locator: TransportLocator;
  /** The flow that issues the token. */
  readonly flow: AuthFlow;
  readonly state$: Behavior<ResolutionState>;
}

export interface TransportResolutionProps {
  role: ConnectionRole;
  locator: TransportLocator;
  flow: AuthFlow;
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
 * Fetches the token for a transport, once, through the homeserver or the JWT
 * service. Nothing connects here: whether the token leads to a connection of
 * its own is only known from what it carries.
 */
export function createTransportResolution(
  scope: ObservableScope,
  {
    role,
    locator,
    flow,
    client,
    ownMembershipIdentity,
    roomId,
    slotId,
    onCsApiMissing,
    logger: parentLogger,
  }: TransportResolutionProps,
): TransportResolution {
  const logger = parentLogger.getChild(
    `[TransportResolution ${JSON.stringify(locator.transport)}]`,
  );
  const state$ = new BehaviorSubject<ResolutionState>({ state: "resolving" });
  let ended = false;
  scope.onEnd(() => (ended = true));

  getSFUConfig({
    client,
    membership: ownMembershipIdentity,
    role,
    flow,
    serverName: locator.serverName,
    roomId,
    slotId,
    logger,
  }).then(
    (config) => {
      if (ended) return;
      logger.debug(
        `Resolved to ${config.url}, room ${config.livekitAlias}, identity ${config.livekitIdentity}`,
      );
      state$.next({ state: "resolved", config, key: resolvedKey(config) });
    },
    (error: unknown) => {
      // The callback acts on the current local transport, which a request
      // that was replaced no longer speaks for.
      if (ended) return;
      // Only the publisher's request rules the API out: a subscriber's may
      // fail this way once the publisher has authenticated and delegated its
      // delayed leave. Where falling back to the OpenID flow is possible, the
      // callback ends this scope, so the failure never shows.
      if (
        error instanceof NoMatrix2AuthorizationService &&
        role === "publisher"
      )
        onCsApiMissing();
      if (ended) return;
      logger.debug(`Failed to get the SFU token: ${error}`);
      state$.next({ state: "error", error: toResolutionError(error) });
    },
  );

  return { role, locator, flow, state$ };
}

function toResolutionError(error: unknown): MatrixRTCError {
  if (error instanceof MatrixRTCError) return error;
  if (error instanceof Error) return new UnknownRTCError(error);
  return new UnknownRTCError(new Error(`${error}`));
}
