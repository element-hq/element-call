/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import fetchMock from "fetch-mock";
import { MatrixError } from "matrix-js-sdk";
import { logger } from "matrix-js-sdk/lib/logger";
import { type LivekitGetTokenResponse } from "matrix-js-sdk/lib/matrixrtc";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockedObject,
  vi,
} from "vitest";

import {
  FailToGetOpenIdToken,
  MatrixRTCError,
  NoMatrix2AuthorizationService,
} from "../../errors";
import { ObservableScope } from "../../reactive/ObservableScope";
import { flushPromises, ownMemberMock } from "../../utils/test";
import { createJWTToken, testJWTToken } from "../../utils/test-fixtures";
import { type ClientGetTokenParts, type ClientOpenIDParts } from "./auth";
import { resolvedKey } from "./auth/types";
import {
  createTransportResolution,
  type ResolutionState,
  type TransportResolution,
  type TransportResolutionProps,
} from "./TransportResolution";

const url = "wss://matrix-rtc.m.localhost/livekit/sfu";
const serviceUrl = "https://matrix-rtc.example.org/livekit/jwt";

let scope: ObservableScope;
let client: MockedObject<ClientGetTokenParts & ClientOpenIDParts>;
let onCsApiMissing: TransportResolutionProps["onCsApiMissing"];

beforeEach(() => {
  scope = new ObservableScope();
  onCsApiMissing = vi.fn();
  client = vi.mocked<ClientGetTokenParts & ClientOpenIDParts>({
    getOpenIdToken: vi.fn().mockResolvedValue({
      access_token: "rYsmGUEwNjKgJYyeNUkZseJN",
      token_type: "Bearer",
      matrix_server_name: "example.org",
      expires_in: 3600,
    }),
    getLivekitToken: vi.fn().mockResolvedValue({ jwt: testJWTToken }),
  });
});

afterEach(() => {
  vi.useRealTimers();
  scope.end();
  fetchMock.reset();
});

/** A subscriber's token request through the client-server API, unless said otherwise. */
function resolve(
  props: Partial<TransportResolutionProps> = {},
): TransportResolution {
  return createTransportResolution(scope, {
    role: "subscriber",
    locator: { transport: { type: "livekit", url }, serverName: "m.localhost" },
    flow: { kind: "csApi", url },
    client,
    ownMembershipIdentity: ownMemberMock,
    roomId: "!roomID:example.org",
    slotId: "m.call#ROOM",
    onCsApiMissing,
    logger,
    ...props,
  });
}

async function settled(
  resolution: TransportResolution,
): Promise<ResolutionState> {
  await vi.waitFor(() =>
    expect(resolution.state$.value.state).not.toBe("resolving"),
  );
  return resolution.state$.value;
}

describe("createTransportResolution", () => {
  it("is resolving until the token arrives, then says what the token leads to", async () => {
    const token = Promise.withResolvers<LivekitGetTokenResponse>();
    client.getLivekitToken.mockReturnValue(token.promise);
    const resolution = resolve();
    await flushPromises();
    expect(resolution.state$.value).toEqual({ state: "resolving" });

    token.resolve({ jwt: testJWTToken });

    const config = {
      url,
      jwt: testJWTToken,
      livekitAlias: "!example_room_id",
      livekitIdentity: "@me:example.org:ABCDEF",
    };
    expect(await settled(resolution)).toEqual({
      state: "resolved",
      config,
      key: resolvedKey(config),
    });
  });

  it("asks our homeserver for a token from the transport's homeserver", async () => {
    await settled(resolve());

    expect(client.getLivekitToken).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ url, server_name: "m.localhost" }),
    );
  });

  it("fails with the error of the token request", async () => {
    const token = Promise.withResolvers<LivekitGetTokenResponse>();
    client.getLivekitToken.mockReturnValue(token.promise);
    const resolution = resolve();

    const error = new MatrixRTCError("Failed to get token");
    token.reject(error);

    expect(await settled(resolution)).toEqual({ state: "error", error });
  });

  it("wraps an error that is not the SDK's own", async () => {
    // The request is retried with a backoff before it fails for good
    vi.useFakeTimers();
    client.getLivekitToken.mockRejectedValue(
      new MatrixError(
        {
          errcode: "M_LOOKUP_FAILED",
          error: "Failed to look up user info from homeserver",
        },
        500,
      ),
    );

    const resolution = resolve();
    await vi.runAllTimersAsync();
    const state = resolution.state$.value;

    if (state.state !== "error" || !(state.error.cause instanceof Error))
      expect.fail("Expected an error state but got " + JSON.stringify(state));
    else
      expect(state.error.cause.message).toContain(
        "Failed to look up user info from homeserver",
      );
  });

  it("gets a publisher's token for a livekit_service_url transport from the JWT service", async () => {
    fetchMock.post(`${serviceUrl}/sfu/get`, {
      status: 200,
      body: { url: "wss://sfu", jwt: testJWTToken },
    });

    const state = await settled(
      resolve({
        role: "publisher",
        locator: {
          transport: { type: "livekit", livekit_service_url: serviceUrl },
          serverName: "example.org",
        },
        flow: { kind: "openID", serviceUrl },
      }),
    );

    expect(client.getLivekitToken).not.toHaveBeenCalled();
    expect(fetchMock.called(`${serviceUrl}/sfu/get`)).toBe(true);
    expect(state).toMatchObject({
      state: "resolved",
      // The SFU is the one the service names, not anything in the transport
      config: { url: "wss://sfu", livekitAlias: "!example_room_id" },
    });
  });

  it.each([
    ["no room", { sub: "identity", video: {} }],
    ["no identity", { video: { room: "room" } }],
  ])(
    "fails, as without a token, where the homeserver's token names %s",
    async (_what, claims) => {
      client.getLivekitToken.mockResolvedValue({ jwt: unsignedJWT(claims) });

      const state = await settled(resolve());

      expect(state).toEqual({
        state: "error",
        error: expect.any(MatrixRTCError),
      });
    },
  );

  it("fails, as without a token, where the JWT service's token cannot be decoded", async () => {
    fetchMock.post(`${serviceUrl}/get_token`, {
      status: 200,
      body: { url: "wss://sfu", jwt: "not a token" },
    });

    const state = await settled(
      resolve({ flow: { kind: "openID", serviceUrl } }),
    );

    expect(state).toEqual({
      state: "error",
      error: expect.any(FailToGetOpenIdToken),
    });
  });

  it("resolves two homeservers' tokens for one SFU room and identity to the same key", async () => {
    const elsewhere = resolve({
      locator: {
        transport: { type: "livekit", url },
        serverName: "elsewhere.org",
      },
    });
    const here = resolve();

    const [a, b] = [await settled(here), await settled(elsewhere)];

    expect(client.getLivekitToken).toHaveBeenCalledTimes(2);
    expect(a.state === "resolved" && b.state === "resolved" && a.key).toBe(
      b.state === "resolved" && b.key,
    );
  });

  it("resolves a token for another identity to another key", async () => {
    const here = await settled(resolve());
    client.getLivekitToken.mockResolvedValue({
      jwt: createJWTToken("someone else", "!example_room_id"),
    });
    const other = await settled(resolve());

    expect(here.state === "resolved" && here.key).not.toBe(
      other.state === "resolved" && other.key,
    );
  });

  it.each([
    ["reports", "publisher", 1],
    // A 404 there, once we publish through the API, is not the API missing
    ["does not report", "subscriber", 0],
  ] as const)(
    "%s the CS API missing as a %s where the homeserver lacks the endpoint",
    async (_what, role, reports) => {
      client.getLivekitToken.mockRejectedValue(
        new MatrixError({ errcode: "M_UNRECOGNIZED" }, 404),
      );

      const state = await settled(resolve({ role }));

      expect(onCsApiMissing).toHaveBeenCalledTimes(reports);
      expect(state).toEqual({
        state: "error",
        error: expect.any(NoMatrix2AuthorizationService),
      });
    },
  );

  it("does not show as failed when reporting the CS API missing gets it replaced", async () => {
    client.getLivekitToken.mockRejectedValue(
      new MatrixError({ errcode: "M_UNRECOGNIZED" }, 404),
    );
    const reported = Promise.withResolvers<void>();
    const resolution = resolve({
      role: "publisher",
      onCsApiMissing: () => {
        scope.end();
        reported.resolve();
      },
    });

    await reported.promise;
    await flushPromises();

    expect(resolution.state$.value).toEqual({ state: "resolving" });
  });

  it("does not report the CS API missing once its scope has ended", async () => {
    const token = Promise.withResolvers<LivekitGetTokenResponse>();
    client.getLivekitToken.mockReturnValue(token.promise);
    resolve({ role: "publisher" });

    scope.end();
    token.reject(new NoMatrix2AuthorizationService(new Error("404")));
    await flushPromises();

    expect(onCsApiMissing).not.toHaveBeenCalled();
  });

  it("does not report the CS API missing where the homeserver refuses the request", async () => {
    client.getLivekitToken.mockRejectedValue(
      new MatrixError({ errcode: "M_FORBIDDEN" }, 403),
    );

    const state = await settled(resolve({ role: "publisher" }));

    expect(state.state).toBe("error");
    expect(onCsApiMissing).not.toHaveBeenCalled();
  });

  it("keeps a token that arrives after its scope has ended to itself", async () => {
    const token = Promise.withResolvers<LivekitGetTokenResponse>();
    client.getLivekitToken.mockReturnValue(token.promise);
    const resolution = resolve();

    scope.end();
    token.resolve({ jwt: testJWTToken });
    await flushPromises();

    expect(resolution.state$.value).toEqual({ state: "resolving" });
  });
});

function unsignedJWT(claims: object): string {
  return [{}, claims, {}].map((d) => global.btoa(JSON.stringify(d))).join(".");
}
