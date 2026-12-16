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
  type SFUConfig,
  sfuRoomKey,
} from "./types";

describe("sfuRoomKey", () => {
  const config: SFUConfig = {
    url: "wss://sfu.example.org",
    jwt: "a",
    livekitAlias: "room",
    livekitIdentity: "identity",
  };

  it("is the same for two tokens to one room, whatever the identity", () => {
    expect(sfuRoomKey({ ...config, jwt: "b", livekitIdentity: "other" })).toBe(
      sfuRoomKey(config),
    );
  });

  it.each([
    ["another room", { livekitAlias: "other" }],
    ["another SFU", { url: "wss://other.example.org" }],
    ["a url that differs in a trailing slash", { url: `${config.url}/` }],
    ["a url that differs in case", { url: "wss://SFU.example.org" }],
  ])("differs for %s", (_name, change) => {
    expect(sfuRoomKey({ ...config, ...change })).not.toBe(sfuRoomKey(config));
  });

  it("tells a room on one SFU from the same parts split differently", () => {
    expect(sfuRoomKey({ ...config, url: "a", livekitAlias: "b,c" })).not.toBe(
      sfuRoomKey({ ...config, url: "a,b", livekitAlias: "c" }),
    );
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
