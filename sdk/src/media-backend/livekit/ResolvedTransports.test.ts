/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk";
import { logger } from "matrix-js-sdk/lib/logger";
import { BehaviorSubject } from "rxjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MatrixRTCError } from "../../errors";
import { type Behavior } from "../../reactive/Behavior";
import { Epoch, ObservableScope } from "../../reactive/ObservableScope";
import { flushPromises, ownMemberMock, testScope } from "../../utils/test";
import { type SFUConfig, type TransportLocator } from "./auth";
import { sfuRoomKey } from "./auth/types";
import {
  convertToApiResolvedTransport,
  createResolvedTransportMap$,
  type ResolvedTransportMap,
  transportKey,
  type TransportResolution,
} from "./ResolvedTransports";

const url = "wss://sfu.example.org";
const ours: TransportLocator = {
  transport: { type: "livekit", url },
  serverName: "example.org",
};
/** Another homeserver in front of the SFU we publish on. */
const sameSfuElsewhere: TransportLocator = {
  transport: ours.transport,
  serverName: "elsewhere.org",
};
const otherSfu: TransportLocator = {
  transport: { type: "livekit", url: "wss://sfu.sample.com" },
  serverName: "sample.com",
};
const localConfig: SFUConfig = {
  url,
  jwt: "local",
  livekitAlias: "room",
  livekitIdentity: "identity",
};

function jwt(room: string, identity = "identity"): string {
  const payload = JSON.stringify({ sub: identity, video: { room } });
  return `header.${global.btoa(payload)}.signature`;
}

type TokenRequest = Parameters<MatrixClient["getLivekitToken"]>[0];
type Token = Awaited<ReturnType<MatrixClient["getLivekitToken"]>>;

/** The token requests made through the homeserver, each for the test to answer. */
let requests: (TokenRequest & PromiseWithResolvers<Token>)[];
const client = {
  getOpenIdToken: vi.fn(),
  getLivekitToken: vi.fn(async (request: TokenRequest) => {
    const pending = Promise.withResolvers<Token>();
    requests.push({ ...request, ...pending });
    return pending.promise;
  }),
};

beforeEach(() => {
  requests = [];
  client.getLivekitToken.mockClear();
});

function create(
  remote: TransportLocator[],
  scope = testScope(),
): {
  remoteTransports$: BehaviorSubject<Epoch<TransportLocator[]>>;
  map$: Behavior<Epoch<ResolvedTransportMap>>;
} {
  const remoteTransports$ = new BehaviorSubject(new Epoch(remote, 0));
  const map$ = createResolvedTransportMap$({
    scope,
    local: { ...ours, csApiUsable: true, config: localConfig },
    remoteTransports$,
    client,
    ownMembershipIdentity: ownMemberMock,
    roomId: "!room:example.org",
    slotId: "m.call#ROOM",
    logger,
  });
  return { remoteTransports$, map$ };
}

describe("transportKey", () => {
  it("tells one transport on two homeservers apart", () => {
    expect(transportKey(ours)).not.toBe(transportKey(sameSfuElsewhere));
    expect(transportKey(ours)).toBe(transportKey({ ...ours }));
  });
});

describe("convertToApiResolvedTransport", () => {
  it("reports what the token says, as one object per token", async () => {
    const { map$ } = create([otherSfu]);
    const resolution = (): TransportResolution =>
      map$.value.value.forTransport(otherSfu)!;
    expect(convertToApiResolvedTransport(resolution())).toBeUndefined();

    requests[0].resolve({ jwt: jwt("another room", "someone") });
    await flushPromises();

    const resolved = convertToApiResolvedTransport(resolution());
    expect(resolved).toEqual({
      type: "livekit",
      url: "wss://sfu.sample.com",
      token: jwt("another room", "someone"),
      roomAlias: "another room",
      identity: "someone",
    });
    // A later snapshot of the same token is not a new fetch
    expect(convertToApiResolvedTransport(resolution())).toBe(resolved);
  });

  it("reports nothing for a transport whose token could not be fetched", async () => {
    const { map$ } = create([otherSfu]);
    requests[0].reject(new MatrixRTCError("refused"));
    await flushPromises();
    expect(
      convertToApiResolvedTransport(map$.value.value.forTransport(otherSfu)!),
    ).toBeUndefined();
  });
});

describe("createResolvedTransportMap$", () => {
  it("has the local transport resolved from the start, with the token it was given", () => {
    const { map$ } = create([]);

    const { local } = map$.value.value;
    expect(local).toEqual({
      locator: ours,
      local: true,
      state: {
        state: "resolved",
        config: localConfig,
        key: sfuRoomKey(localConfig),
      },
    });
    expect(map$.value.value.all()).toEqual([local]);
    expect(requests).toHaveLength(0);
  });

  it("shares our token with a member on our own transport, without a request", () => {
    const { map$ } = create([{ ...ours }]);

    expect(requests).toHaveLength(0);
    expect(map$.value.value.forTransport({ ...ours })).toBe(
      map$.value.value.local,
    );
  });

  it("requests a subscriber token per transport, and resolves each to the room its token names", async () => {
    const { map$ } = create([sameSfuElsewhere, otherSfu]);

    expect(requests.map(({ url, server_name }) => [url, server_name])).toEqual([
      [url, "elsewhere.org"],
      ["wss://sfu.sample.com", "sample.com"],
    ]);
    expect(map$.value.value.forTransport(sameSfuElsewhere)).toEqual({
      locator: sameSfuElsewhere,
      local: false,
      state: { state: "resolving" },
    });

    requests[0].resolve({ jwt: jwt("room") });
    requests[1].resolve({ jwt: jwt("another room") });
    await flushPromises();

    // Another homeserver's token for our SFU leads to the room we publish in
    const shared = map$.value.value.forTransport(sameSfuElsewhere)!.state;
    expect(shared).toMatchObject({
      state: "resolved",
      key: sfuRoomKey(localConfig),
      config: { url, jwt: jwt("room") },
    });
    const other = map$.value.value.forTransport(otherSfu)!.state;
    expect(other).toMatchObject({ state: "resolved" });
    expect(other.state === "resolved" && other.key).not.toBe(
      sfuRoomKey(localConfig),
    );
  });

  it("requests once for a transport however often it is listed", () => {
    create([otherSfu, { ...otherSfu }]);
    expect(requests).toHaveLength(1);
  });

  it("keeps a failed request as the entry's error, apart from the others", async () => {
    const { map$ } = create([sameSfuElsewhere, otherSfu]);
    const error = new MatrixRTCError("refused");

    requests[0].reject(error);
    requests[1].resolve({ jwt: jwt("another room") });
    await flushPromises();

    expect(map$.value.value.forTransport(sameSfuElsewhere)!.state).toEqual({
      state: "error",
      error,
    });
    expect(map$.value.value.forTransport(otherSfu)!.state.state).toBe(
      "resolved",
    );
  });

  it("requests a token for a transport that appears later, and keeps the ones it has", async () => {
    const { map$, remoteTransports$ } = create([otherSfu]);
    requests[0].resolve({ jwt: jwt("another room") });
    await flushPromises();
    const before = map$.value.value.forTransport(otherSfu)!.state;

    remoteTransports$.next(new Epoch([otherSfu, sameSfuElsewhere], 1));

    expect(map$.value.epoch).toBe(1);
    expect(requests).toHaveLength(2);
    expect(map$.value.value.forTransport(otherSfu)!.state).toBe(before);
    expect(map$.value.value.forTransport(sameSfuElsewhere)!.state.state).toBe(
      "resolving",
    );
  });

  it("drops a transport with the last member naming it, and ignores its late token", async () => {
    const { map$, remoteTransports$ } = create([otherSfu]);

    remoteTransports$.next(new Epoch([], 1));
    expect(map$.value.value.forTransport(otherSfu)).toBeNull();
    const emitted = map$.value;

    requests[0].resolve({ jwt: jwt("another room") });
    await flushPromises();
    expect(map$.value).toBe(emitted);

    // Named again, it is asked for again
    remoteTransports$.next(new Epoch([otherSfu], 2));
    expect(requests).toHaveLength(2);
  });

  it("ignores a token that arrives after the scope has ended", async () => {
    const scope = new ObservableScope();
    const { map$ } = create([otherSfu], scope);
    const emitted = map$.value;

    scope.end();
    requests[0].resolve({ jwt: jwt("another room") });
    await flushPromises();

    expect(map$.value).toBe(emitted);
  });
});
