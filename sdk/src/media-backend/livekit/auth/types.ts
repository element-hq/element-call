/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type UnstableLivekitTransport } from "matrix-js-sdk/lib/matrixrtc";

import { MatrixRTCError } from "../../../errors";

/**
 * A transport and the homeserver it belongs to. The server name is what our
 * homeserver asks for a token for a transport with a `url`, over federation
 * where the server is not ours; a JWT service is reached directly.
 */
export interface TransportLocator {
  transport: UnstableLivekitTransport;
  serverName: string;
}

/** Whether we publish on a transport or only subscribe to it. */
export type ConnectionRole = "publisher" | "subscriber";

/** What authenticating with a transport yields: where to connect and with what. */
export interface SFUConfig {
  /**
   * The WebSocket URL of the SFU, as opposed to the JWT service URL in the
   * transport. The legacy JWT service returns it; the client-server API flow
   * has it from the transport.
   */
  url: string;
  jwt: string;
  livekitAlias: string;
  livekitIdentity: string;
}

/** The parts of the JWT payload the backend reads. */
export interface SFUJWTPayload {
  /** The subject: the participant identity the token carries. */
  sub: string;
  video: {
    room: string;
    /** Whether the token lets us publish; a homeserver may deny this to remote publishers. */
    canPublish?: boolean;
  };
}

/** Completes the SFU websocket url and the JWT with what the JWT payload says. */
export function extractFullConfigFromToken(sfuConfig: {
  url: string;
  jwt: string;
}): SFUConfig {
  const payload = decodeSFUJWTPayload(sfuConfig.jwt);
  return {
    jwt: sfuConfig.jwt,
    url: sfuConfig.url,
    livekitAlias: payload.video.room,
    livekitIdentity: payload.sub,
  };
}

// Branded, so that only values returned by `resolvedKey` can be used as keys
export type ResolvedKey = string & { __resolvedKey: true };

/**
 * What a token leads to: the SFU it is presented to, and the room and the
 * identity it carries. Two tokens with the same key would have us connect to
 * the same SFU room twice under the same participant identity, which leaves
 * only one working connection.
 */
export function resolvedKey({
  url,
  livekitAlias,
  livekitIdentity,
}: SFUConfig): ResolvedKey {
  // The token service compares SFU urls as plain strings, so normalising the
  // url here would merge two that it tells apart
  return JSON.stringify([url, livekitAlias, livekitIdentity]) as ResolvedKey;
}

/**
 * Decodes the payload of an SFU JWT, without verifying its signature.
 *
 * @throws {@link MatrixRTCError} if the room or the identity cannot be read.
 */
export function decodeSFUJWTPayload(jwt: string): SFUJWTPayload {
  let payload: unknown;
  try {
    payload = JSON.parse(decodeBase64Url(jwt.split(".")[1]));
  } catch (e) {
    throw new MatrixRTCError(
      "The SFU token cannot be decoded",
      undefined,
      undefined,
      { cause: e },
    );
  }
  if (!isSFUJWTPayload(payload))
    throw new MatrixRTCError("The SFU token names no room or no identity");
  return payload;
}

function isSFUJWTPayload(payload: unknown): payload is SFUJWTPayload {
  if (typeof payload !== "object" || payload === null) return false;
  const { sub, video } = payload as Partial<SFUJWTPayload>;
  return (
    isNonEmptyString(sub) &&
    typeof video === "object" &&
    video !== null &&
    isNonEmptyString(video.room)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function decodeBase64Url(encoded: string): string {
  // JWT segments are base64url, which `atob` rejects
  const binary = global.atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(
    Uint8Array.from(binary, (char) => char.charCodeAt(0)),
  );
}
