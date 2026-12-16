/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Authentication with a LiveKit transport.
 */

import { type Logger } from "matrix-js-sdk/lib/logger";
import { type UnstableLivekitTransport } from "matrix-js-sdk/lib/matrixrtc";
import { type CallMembershipIdentityParts } from "matrix-js-sdk/lib/matrixrtc/EncryptionManager";

import { NoMatrix2AuthorizationService } from "../../../errors";
import * as csApi from "./csApi";
import * as openID from "./openID";
import { type ConnectionRole, type SFUConfig } from "./types";

export type { ClientOpenIDParts } from "./openID";
export type { ClientGetTokenParts, ClientDelegationParts } from "./csApi";
export type * from "./types";

export interface GetSFUConfigParams {
  client: csApi.ClientGetTokenParts & openID.ClientOpenIDParts;
  membership: CallMembershipIdentityParts;
  /** The flow to authenticate with, as chosen by {@link chooseAuthFlow}. */
  flow: AuthFlow;
  /** The homeserver the transport belongs to. */
  serverName: string;
  roomId: string;
  slotId: string;
  role: ConnectionRole;
  logger: Logger;
}

/**
 * Gets an {@link SFUConfig} for connecting to a transport through the given
 * auth flow.
 *
 * @throws {@link NoMatrix2AuthorizationService} if the client-server API flow
 * finds the API missing.
 */
export async function getSFUConfig({
  client,
  membership,
  flow,
  serverName,
  roomId,
  slotId,
  role,
  logger,
}: GetSFUConfigParams): Promise<SFUConfig> {
  if (flow.kind === "openID") {
    return await openID.getSFUConfig({
      client,
      membership,
      serviceUrl: flow.serviceUrl,
      roomId,
      slotId,
      role,
      logger,
    });
  } else {
    try {
      return await csApi.getSFUConfig({
        client,
        membership,
        url: flow.url,
        serverName,
        roomId,
        slotId,
      });
    } catch (e) {
      if (csApi.isCsApiUnavailable(e)) {
        logger.warn(
          `Homeserver does not support the MSC4195 get_token endpoint, cannot get token for transport ${flow.url}`,
        );
        // This is our own homeserver's answer. as per MSC4195, only 403 /
        // M_FORBIDDEN and 400 / M_INVALID_PARAM are forwarded from the remote
        // server. Any other remote error becomes 502 / M_UNKNOWN on the
        // client-server API.
        throw new NoMatrix2AuthorizationService(e as Error);
      }
      throw e;
    }
  }
}

export type AuthenticateWithTransportParams = Omit<
  GetSFUConfigParams,
  "flow"
> & { transport: UnstableLivekitTransport };

/**
 * Authenticates with a transport once, outside any session. This automatically
 * falls back from the client-server API flow to the OpenID flow if needed and
 * possible.
 *
 * @throws {@link NoMatrix2AuthorizationService} if the client-server API is missing
 * but the transport does not allow falling back to the OpenID flow.
 */
export async function authenticateWithTransport(
  params: AuthenticateWithTransportParams,
): Promise<SFUConfig> {
  return (await authenticateWithFallback(params)).config;
}

/** What authenticating with a transport yields, and the flow that issued it. */
export interface AuthenticatedTransport {
  config: SFUConfig;
  flow: AuthFlow;
}

/**
 * Authenticates with a transport through the client-server API flow where the
 * transport allows it, and through the OpenID flow where the API turns out to
 * be missing and the transport names a JWT service.
 *
 * @throws {@link NoMatrix2AuthorizationService} if the client-server API is missing
 * but the transport does not allow falling back to the OpenID flow.
 */
export async function authenticateWithFallback({
  transport,
  ...params
}: AuthenticateWithTransportParams): Promise<AuthenticatedTransport> {
  const preferred = chooseAuthFlow(transport, true);
  try {
    return {
      config: await getSFUConfig({ ...params, flow: preferred }),
      flow: preferred,
    };
  } catch (e) {
    const flow = chooseAuthFlow(transport, false);
    // Nothing else to try unless the API is missing and there is a JWT service
    if (!(e instanceof NoMatrix2AuthorizationService) || flow.kind !== "openID")
      throw e;
    // The MSC defines no unstable feature flag, so the failed request is how
    // the API is found missing
    return { config: await getSFUConfig({ ...params, flow }), flow };
  }
}

export interface DelegateDelayedLeaveParams {
  client: csApi.ClientDelegationParts & openID.ClientOpenIDParts;
  membership: CallMembershipIdentityParts;
  /** The flow that issued the token we publish with. */
  flow: AuthFlow;
  roomId: string;
  slotId: string;
  delayId: string;
  /** How long the service waits before sending the leave, for the JWT service flow. */
  delayTimeoutMs: number;
  logger: Logger;
}

/**
 * Hands the delayed leave to the service that authenticated us as a
 * publisher, so that the identity it watches for on the SFU is the one we
 * publish under.
 */
export async function delegateDelayedLeave({
  client,
  membership,
  flow,
  roomId,
  slotId,
  delayId,
  delayTimeoutMs,
  logger,
}: DelegateDelayedLeaveParams): Promise<void> {
  if (flow.kind === "csApi") {
    try {
      await csApi.delegateDelayedLeave({
        client,
        membership,
        url: flow.url,
        roomId,
        slotId,
        delayId,
      });
    } catch (e) {
      if (csApi.isCsApiUnavailable(e))
        logger.error(
          "Server misconfigured: transport contains a 'url' field but server does not support the MSC4195 delegate_delayed_leave endpoint",
        );
      throw e;
    }
  } else {
    // The token this issues is discarded; the request is what hands the leave over
    await openID.getSFUConfig({
      client,
      membership,
      serviceUrl: flow.serviceUrl,
      roomId,
      slotId,
      role: "publisher",
      delayEndpointBaseUrl: client.baseUrl,
      delayId,
      delayTimeoutMs,
      logger,
    });
  }
}

/** The flow with which the local member authenticates against a transport. */
export type AuthFlow =
  | { kind: "csApi"; url: string }
  | { kind: "openID"; serviceUrl: string };

/**
 * Chooses which auth flow to use for a given transport.
 */
export function chooseAuthFlow(
  transport: UnstableLivekitTransport,
  csApiUsable: boolean,
): AuthFlow {
  // If we only have url, we have no choice but to use the CS API.
  if ("url" in transport && !("livekit_service_url" in transport))
    return { kind: "csApi", url: transport.url };

  // If we have both url and livekit_service_url, prefer the CS API if it is usable.
  if ("url" in transport && csApiUsable)
    return { kind: "csApi", url: transport.url };

  // If the CS API is not usable or we only have livekit_service_url, fall back
  // to using the OpenID flow.
  return { kind: "openID", serviceUrl: transport.livekit_service_url };
}
