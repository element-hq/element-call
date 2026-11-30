/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  ConnectionError,
  HTTPError,
  type MatrixClient,
  MatrixError,
} from "matrix-js-sdk";
import { type CallMembershipIdentityParts } from "matrix-js-sdk/lib/matrixrtc/EncryptionManager";

import { doNetworkOperationWithRetry } from "../../../utils/network";
import { extractFullConfigFromToken, type SFUConfig } from "./types";

/**
 * In widget mode the host may refuse an action before any request is made,
 * which surfaces as a plain error. Asking again cannot change its answer, so
 * only errors from the network are worth retrying.
 */
function isNetworkError(e: unknown): boolean {
  return e instanceof HTTPError || e instanceof ConnectionError;
}

/**
 * Whether an error means the homeserver does not implement the MSC4195
 * endpoints. Such a homeserver answers with whatever it uses for unknown
 * routes (Synapse: 404 with `M_UNRECOGNIZED`), so any 404 counts.
 */
export function isCsApiUnavailable(e: unknown): boolean {
  const answer = unwrapErrorDetails(e);
  return (
    answer !== undefined &&
    (answer.status === 404 ||
      answer.errcode === "M_NOT_FOUND" ||
      answer.errcode === "M_UNRECOGNIZED")
  );
}

/**
 * Tries to unwrap the details from an unknown error object, regardless of whether
 * it came from the Widget API or not.
 */
function unwrapErrorDetails(
  e: unknown,
): { status?: number; errcode?: string } | undefined {
  // If the error is an instance of `MatrixError`, take its details directly.
  if (e instanceof MatrixError) {
    return { status: e.httpStatus, errcode: e.errcode };
  }

  // If the error originated from the widget API, try to extract the bundled
  // Matrix API error. We identify the widget's `WidgetApiResponseError` by
  // the shape of its payload to avoid making the SDK dependent on the widget
  // API. This isn't great, but we'll drop this branch anyway once we eliminate
  // usage of the widget API.
  if (e instanceof Error && "data" in e) {
    const relayed = (
      e as {
        data?: {
          matrix_api_error?: {
            http_status?: unknown;
            response?: { errcode?: unknown };
          };
        };
      }
    ).data?.matrix_api_error;
    if (typeof relayed === "object" && relayed !== null) {
      const { http_status: status, response } = relayed;
      const errcode = response?.errcode;
      return {
        status: typeof status === "number" ? status : undefined,
        errcode: typeof errcode === "string" ? errcode : undefined,
      };
    }
  }

  // We're not able to extract any details from this error.
  return undefined;
}

export type ClientGetTokenParts = Pick<MatrixClient, "getLivekitToken">;

export interface GetSFUConfigParams {
  client: ClientGetTokenParts;
  /** Our own membership identity; the member id is what the token is issued for. */
  membership: CallMembershipIdentityParts;
  /** The WebSocket URL of the SFU to get a token for. */
  url: string;
  /** The homeserver the SFU belongs to. */
  serverName: string;
  roomId: string;
  slotId: string;
}

/** Gets an SFU token through the homeserver's MSC4195 `get_token` endpoint. */
export async function getSFUConfig({
  client,
  membership,
  url,
  serverName,
  roomId,
  slotId,
}: GetSFUConfigParams): Promise<SFUConfig> {
  const res = await doNetworkOperationWithRetry(
    async () =>
      client.getLivekitToken({
        url,
        server_name: serverName,
        room_id: roomId,
        slot_id: slotId,
        member_id: membership.memberId,
      }),
    isNetworkError,
  );
  return extractFullConfigFromToken({ url, jwt: res.jwt });
}

export type ClientDelegationParts = Pick<
  MatrixClient,
  "delegateDelayedLeave" | "baseUrl"
>;

export interface DelegateDelayedLeaveParams {
  client: ClientDelegationParts;
  membership: CallMembershipIdentityParts;
  /** The WebSocket URL of the SFU we publish on. */
  url: string;
  roomId: string;
  slotId: string;
  /** The delay ID of the leave event to hand over. */
  delayId: string;
}

/**
 * Hands the delayed leave to the homeserver through the MSC4195
 * `delegate_delayed_leave` endpoint, which sends it once we drop off the SFU.
 */
export async function delegateDelayedLeave({
  client,
  membership,
  url,
  roomId,
  slotId,
  delayId,
}: DelegateDelayedLeaveParams): Promise<void> {
  await doNetworkOperationWithRetry(
    async () =>
      client.delegateDelayedLeave({
        url,
        room_id: roomId,
        slot_id: slotId,
        member_id: membership.memberId,
        delay_id: delayId,
      }),
    isNetworkError,
  );
}
