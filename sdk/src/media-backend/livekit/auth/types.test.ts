/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { MatrixRTCError } from "../../../errors";
import {
  decodeSFUJWTPayload,
  extractFullConfigFromToken,
  resolvedKey,
  type SFUConfig,
} from "./types";

describe("resolvedKey", () => {
  const config: SFUConfig = {
    url: "wss://sfu.example.org",
    jwt: "one token",
    livekitAlias: "room",
    livekitIdentity: "identity",
  };

  it("is the same for two tokens to the same SFU, room and identity", () => {
    expect(resolvedKey({ ...config, jwt: "another token" })).toBe(
      resolvedKey(config),
    );
  });

  it.each([
    ["SFU", { url: "wss://sfu.sample.com" }],
    ["room", { livekitAlias: "another room" }],
    ["identity", { livekitIdentity: "another identity" }],
  ])("differs for another %s", (_what, difference) => {
    expect(resolvedKey({ ...config, ...difference })).not.toBe(
      resolvedKey(config),
    );
  });

  it.each([
    ["a trailing slash", "wss://sfu.example.org/"],
    ["the case of the host", "wss://SFU.example.org"],
    ["an explicit default port", "wss://sfu.example.org:443"],
  ])("tells SFU urls apart by %s", (_what, url) => {
    expect(resolvedKey({ ...config, url })).not.toBe(resolvedKey(config));
  });
});

describe("decodeSFUJWTPayload", () => {
  it("decodes a payload whose base64url has - and _ and no padding", () => {
    // Chosen so that the encoding needs both characters and padding
    const claims = { sub: "??>>??>>?", video: { room: "rööm>?" } };
    const segment = base64Url(claims);
    expect(segment).toMatch(/-/);
    expect(segment).toMatch(/_/);
    expect(segment.length % 4).not.toBe(0);

    expect(decodeSFUJWTPayload(jwt(segment))).toEqual(claims);
  });

  it("decodes a payload in padded standard base64", () => {
    const claims = { sub: "identity", video: { room: "room!" } };
    const segment = global.btoa(JSON.stringify(claims));
    expect(segment).toMatch(/=$/);

    expect(decodeSFUJWTPayload(jwt(segment))).toEqual(claims);
  });

  it("keeps the grants the backend reads", () => {
    const claims = {
      sub: "identity",
      video: { room: "room", canPublish: false },
    };
    expect(decodeSFUJWTPayload(jwt(base64Url(claims))).video.canPublish).toBe(
      false,
    );
  });

  it.each([
    ["is not a JWT", "not a token"],
    ["has no payload", "header"],
    ["has a payload that is not base64", jwt("%%%")],
    ["has a payload that is not JSON", jwt(global.btoa("not json"))],
    ["has a payload that is not an object", jwt(base64Url("a string"))],
    ["has no identity", jwt(base64Url({ video: { room: "room" } }))],
    [
      "has an empty identity",
      jwt(base64Url({ sub: "", video: { room: "r" } })),
    ],
    ["has no video grant", jwt(base64Url({ sub: "identity" }))],
    ["has no room", jwt(base64Url({ sub: "identity", video: {} }))],
    ["has an empty room", jwt(base64Url({ sub: "id", video: { room: "" } }))],
    [
      "has a room that is not a string",
      jwt(base64Url({ sub: "identity", video: { room: 1 } })),
    ],
  ])("rejects a token that %s", (_what, token) => {
    expect(() => decodeSFUJWTPayload(token)).toThrow(MatrixRTCError);
    expect(() =>
      extractFullConfigFromToken({ url: "wss://sfu", jwt: token }),
    ).toThrow(MatrixRTCError);
  });
});

describe("extractFullConfigFromToken", () => {
  it("completes the url and the token with the room and the identity", () => {
    const token = jwt(base64Url({ sub: "identity", video: { room: "room" } }));
    expect(
      extractFullConfigFromToken({ url: "wss://sfu", jwt: token }),
    ).toEqual({
      url: "wss://sfu",
      jwt: token,
      livekitAlias: "room",
      livekitIdentity: "identity",
    });
  });
});

function jwt(payloadSegment: string): string {
  return `header.${payloadSegment}.signature`;
}

function base64Url(claims: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(claims));
  return global
    .btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
