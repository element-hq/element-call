/*
Copyright 2025 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  DisconnectReason,
  type RemoteParticipant,
  type Room as LivekitRoom,
  RoomEvent,
} from "livekit-client";
import { logger } from "matrix-js-sdk/lib/logger";
import { BehaviorSubject } from "rxjs";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  type MockedObject,
  test,
  vi,
} from "vitest";

import { DuplicateIdentityError, MatrixRTCError } from "../../errors";
import { type Behavior } from "../../reactive/Behavior";
import { Epoch, ObservableScope } from "../../reactive/ObservableScope";
import { flushPromises, ownMemberMock } from "../../utils/test";
import {
  type AuthFlow,
  type ConnectionRole,
  type SFUConfig,
  type TransportLocator,
} from "./auth";
import { resolvedKey } from "./auth/types";
import { Connection } from "./Connection.ts";
import { type ConnectionFactory } from "./ConnectionFactory.ts";
import { createConnectionMap$, ConnectionMap } from "./ConnectionMap.ts";
import { ConnectionSlots } from "./ConnectionSlots";
import { fakeLivekitRoom, sfuConfig } from "./test";
import {
  type ResolutionState,
  type TransportResolution,
} from "./TransportResolution";

const TRANSPORT_1: TransportLocator = {
  transport: {
    type: "livekit",
    livekit_service_url: "https://lk.example.org",
  },
  serverName: "example.org",
};

const TRANSPORT_2: TransportLocator = {
  transport: {
    type: "livekit",
    livekit_service_url: "https://lk.sample.com",
  },
  serverName: "sample.com",
};

const SERVICE_URL_TRANSPORT: TransportLocator = {
  transport: {
    type: "livekit",
    livekit_service_url: "https://jwt.example.org",
  },
  serverName: "example.org",
};

const URL_TRANSPORT: TransportLocator = {
  transport: { type: "livekit", url: "wss://sfu.example.org" },
  serverName: "example.org",
};

/** Names the same SFU as URL_TRANSPORT, on another homeserver. */
const URL_TRANSPORT_ELSEWHERE: TransportLocator = {
  transport: URL_TRANSPORT.transport,
  serverName: "elsewhere.org",
};

/** Names the same SFU as URL_TRANSPORT, on a third homeserver. */
const URL_TRANSPORT_THIRD: TransportLocator = {
  transport: URL_TRANSPORT.transport,
  serverName: "third.org",
};

/** Names the same SFU as URL_TRANSPORT and the same service as SERVICE_URL_TRANSPORT. */
const URL_AND_SERVICE_URL_TRANSPORT: TransportLocator = {
  transport: {
    type: "livekit",
    url: "wss://sfu.example.org",
    livekit_service_url: "https://jwt.example.org",
  },
  serverName: "example.org",
};

/** The SFU room and identity that two homeservers in front of one SFU both issue tokens for. */
const SHARED = sfuConfig("wss://sfu.example.org", "shared room", "me");

/** Tells the locators used here apart; not the key the map folds them by. */
const keyFor = ({ transport, serverName }: TransportLocator): string =>
  JSON.stringify([transport, serverName]);

interface FakeResolution extends TransportResolution {
  state$: BehaviorSubject<ResolutionState>;
}

interface CreatedConnection {
  connection: Connection;
  room: MockedObject<LivekitRoom>;
}

let testScope: ObservableScope;
let slots: ConnectionSlots;
let fakeConnectionFactory: ConnectionFactory;
/** What the token for a locator leads to; a locator not listed gets a connection of its own. */
let tokens: Map<string, SFUConfig | "pending">;
// Everything the factory created, the disposed ones included
let resolutions: FakeResolution[];
let connections: CreatedConnection[];

const resolved = (config: SFUConfig): ResolutionState => ({
  state: "resolved",
  config,
  key: resolvedKey(config),
});

/** A token of its own for each token request: its SFU, and an identity no other request gets. */
function ownConfig(locator: TransportLocator, flow: AuthFlow): SFUConfig {
  return flow.kind === "csApi"
    ? sfuConfig(flow.url, "room", `through ${locator.serverName}`)
    : sfuConfig(`wss://sfu.of.${flow.serviceUrl}`, "room", "through service");
}

beforeEach(() => {
  testScope = new ObservableScope();
  slots = new ConnectionSlots();
  tokens = new Map();
  resolutions = [];
  connections = [];
  fakeConnectionFactory = {
    createResolution: vi.fn(
      (
        _scope: ObservableScope,
        role: ConnectionRole,
        locator: TransportLocator,
        flow: AuthFlow,
      ) => {
        const token = tokens.get(keyFor(locator)) ?? ownConfig(locator, flow);
        const resolution: FakeResolution = {
          role,
          locator,
          flow,
          state$: new BehaviorSubject<ResolutionState>(
            token === "pending" ? { state: "resolving" } : resolved(token),
          ),
        };
        resolutions.push(resolution);
        return resolution;
      },
    ),
    // Real connections, so that what reaches `connect` is what is tested
    createConnection: vi.fn(
      (
        scope: ObservableScope,
        role: ConnectionRole,
        config: SFUConfig,
        slots: ConnectionSlots,
      ) => {
        const room = fakeLivekitRoom();
        const connection = new Connection(
          { scope, role, config, slots, livekitRoomFactory: () => room },
          logger,
        );
        connections.push({ connection, room });
        return connection;
      },
    ),
  };
});

afterEach(() => {
  testScope.end();
});

function createMap(
  localTransport: TransportLocator,
  remote: TransportLocator[],
  csApiUsable = true,
  scope = testScope,
): {
  map$: Behavior<Epoch<ConnectionMap>>;
  remoteTransports$: BehaviorSubject<Epoch<TransportLocator[]>>;
} {
  const remoteTransports$ = new BehaviorSubject(new Epoch(remote, 0));
  const map$ = createConnectionMap$({
    scope,
    connectionFactory: fakeConnectionFactory,
    localTransport: { ...localTransport, csApiUsable },
    remoteTransports$,
    slots,
    logger,
    ownMembershipIdentity: ownMemberMock,
  });
  return { map$, remoteTransports$ };
}

const resolutionFor = (locator: TransportLocator): FakeResolution =>
  resolutions.findLast((r) => keyFor(r.locator) === keyFor(locator))!;

const connectionTo = (config: SFUConfig): CreatedConnection[] =>
  connections.filter((c) => c.connection.key === resolvedKey(config));

function participant(identity: string): RemoteParticipant {
  return { identity } as RemoteParticipant;
}

/** Has the participants show up in the room, as livekit-client would report them. */
function setParticipants(
  room: MockedObject<LivekitRoom>,
  participants: RemoteParticipant[],
): void {
  room.remoteParticipants.clear();
  for (const p of participants) room.remoteParticipants.set(p.identity, p);
  room.emit(RoomEvent.ParticipantConnected, participants[0]);
}

describe("token requests", () => {
  test("Should request a token for each transport and connect where each leads", async () => {
    const { map$ } = createMap(TRANSPORT_1, [TRANSPORT_1, TRANSPORT_2]);
    await flushPromises();

    expect(fakeConnectionFactory.createResolution).toHaveBeenCalledTimes(2);
    expect(map$.value.value.getConnections()).toHaveLength(2);
    for (const transport of [TRANSPORT_1, TRANSPORT_2]) {
      const connection = map$.value.value.getConnectionForTransport(transport);
      const created = connections.find((c) => c.connection === connection);
      expect(created?.room.connect).toHaveBeenCalledOnce();
    }
  });

  test("Tags the local transport as the publisher and the rest as subscribers", () => {
    const { map$ } = createMap(TRANSPORT_1, [TRANSPORT_2]);

    const { createResolution } = vi.mocked(fakeConnectionFactory);
    expect(createResolution).toHaveBeenCalledWith(
      expect.anything(),
      "publisher",
      TRANSPORT_1,
      { kind: "openID", serviceUrl: "https://lk.example.org" },
      ownMemberMock,
      expect.anything(),
    );
    expect(createResolution).toHaveBeenCalledWith(
      expect.anything(),
      "subscriber",
      TRANSPORT_2,
      { kind: "openID", serviceUrl: "https://lk.sample.com" },
      ownMemberMock,
      expect.anything(),
    );
    const map = map$.value.value;
    expect(map.getConnectionForTransport(TRANSPORT_1)?.role).toBe("publisher");
    expect(map.getConnectionForTransport(TRANSPORT_2)?.role).toBe("subscriber");
    expect(map.getPublisherConnection()).toBe(
      map.getConnectionForTransport(TRANSPORT_1),
    );
  });

  test("Shares one connection between homeservers advertising the same JWT service", () => {
    const sameServiceElsewhere: TransportLocator = {
      transport: TRANSPORT_1.transport,
      serverName: "elsewhere.org",
    };
    const { map$ } = createMap(TRANSPORT_1, [sameServiceElsewhere]);

    expect(map$.value.value.getConnections().length).toBe(1);
    // The JWT service is reached directly, so the server name plays no
    // part and the local locator is the one used: one request for both
    expect(
      vi.mocked(fakeConnectionFactory).createResolution,
    ).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      "publisher",
      { transport: TRANSPORT_1.transport, serverName: "example.org" },
      { kind: "openID", serviceUrl: "https://lk.example.org" },
      expect.anything(),
      expect.anything(),
    );
  });

  test("Requests a token per homeserver for url transports", () => {
    createMap(URL_TRANSPORT, [URL_TRANSPORT_ELSEWHERE]);

    // Our homeserver asks the named server for the token, so each server
    // name needs its own request, whatever the other's token leads to
    expect(resolutions.map((r) => [r.locator.serverName, r.flow])).toEqual(
      expect.arrayContaining([
        ["example.org", { kind: "csApi", url: "wss://sfu.example.org" }],
        ["elsewhere.org", { kind: "csApi", url: "wss://sfu.example.org" }],
      ]),
    );
    expect(resolutions).toHaveLength(2);
  });

  test("Shares connection between url transport and url + livekit_service_url transport", () => {
    const { map$ } = createMap(URL_AND_SERVICE_URL_TRANSPORT, [
      URL_TRANSPORT,
      SERVICE_URL_TRANSPORT,
    ]);

    const map = map$.value.value;
    // Both get the CS API flow, and with it the same identity on the
    // same SFU. The JWT service assigns another, so it may stay apart.
    expect(map.getConnections().length).toBe(2);
    const shared = map.getConnectionForTransport(URL_AND_SERVICE_URL_TRANSPORT);
    expect(shared).not.toBeNull();
    expect(map.getConnectionForTransport(URL_TRANSPORT)).toBe(shared);
    expect(map.getConnectionForTransport(SERVICE_URL_TRANSPORT)).not.toBe(
      shared,
    );
    expect(
      vi.mocked(fakeConnectionFactory).createResolution,
    ).toHaveBeenCalledWith(
      expect.anything(),
      "publisher",
      URL_AND_SERVICE_URL_TRANSPORT,
      { kind: "csApi", url: "wss://sfu.example.org" },
      ownMemberMock,
      expect.anything(),
    );
  });

  test("Shares connection between livekit_service_url transport and url + livekit_service_url transport without the CS API", () => {
    const { map$ } = createMap(
      SERVICE_URL_TRANSPORT,
      [
        {
          ...URL_AND_SERVICE_URL_TRANSPORT,
          // Should pass even if local server != remote server
          serverName: "elsewhere.org",
        },
      ],
      false,
    );

    const map = map$.value.value;
    // One connection total, since both go through the same JWT service
    expect(map.getConnections().length).toBe(1);
    expect(map.getConnectionForTransport(SERVICE_URL_TRANSPORT)).not.toBeNull();
    expect(map.getConnectionForTransport(SERVICE_URL_TRANSPORT)).toBe(
      map.getConnectionForTransport(URL_AND_SERVICE_URL_TRANSPORT),
    );
  });

  test("Publishes on a url + livekit_service_url transport through the JWT service without the CS API", () => {
    createMap(URL_AND_SERVICE_URL_TRANSPORT, [], false);

    expect(
      vi.mocked(fakeConnectionFactory).createResolution,
    ).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      "publisher",
      URL_AND_SERVICE_URL_TRANSPORT,
      { kind: "openID", serviceUrl: "https://jwt.example.org" },
      ownMemberMock,
      expect.anything(),
    );
  });

  test("Should request a token and start a connection only once", async () => {
    const { map$, remoteTransports$ } = createMap(TRANSPORT_1, [TRANSPORT_1]);
    for (let epoch = 1; epoch < 5; epoch++)
      remoteTransports$.next(new Epoch([TRANSPORT_1], epoch));
    remoteTransports$.next(new Epoch([TRANSPORT_1, TRANSPORT_2], 5));
    await flushPromises();

    expect(map$.value.epoch).toBe(5);
    expect(map$.value.value.getConnections().length).toBe(2);
    expect(fakeConnectionFactory.createResolution).toHaveBeenCalledTimes(2);
    expect(fakeConnectionFactory.createConnection).toHaveBeenCalledTimes(2);
    for (const { room } of connections)
      expect(room.connect).toHaveBeenCalledOnce();
  });

  test("Should cleanup connections when not needed anymore", async () => {
    const { map$, remoteTransports$ } = createMap(TRANSPORT_1, [TRANSPORT_1]);
    remoteTransports$.next(new Epoch([TRANSPORT_1, TRANSPORT_2], 1));
    await flushPromises();
    expect(map$.value.value.getConnections().length).toBe(2);
    const second = map$.value.value.getConnectionForTransport(TRANSPORT_2);

    remoteTransports$.next(new Epoch([TRANSPORT_1], 2));
    await flushPromises();

    const remaining = map$.value.value.getConnections();
    expect(remaining.length).toBe(1);
    // The second connection should have been stopped as it is no longer needed.
    const stopped = connections.find((c) => c.connection === second)!;
    expect(stopped.room.disconnect).toHaveBeenCalled();
    expect(second?.state$.value).toEqual({ state: "stopped" });
    // The first connection should still be active
    const kept = connections.find((c) => c.connection === remaining[0])!;
    expect(kept.room.disconnect).not.toHaveBeenCalled();
  });

  test("Carries the epoch of the transport list into a map emitted for a late token", () => {
    tokens.set(keyFor(TRANSPORT_2), "pending");
    const { map$, remoteTransports$ } = createMap(TRANSPORT_1, []);
    remoteTransports$.next(new Epoch([TRANSPORT_2], 7));
    expect(map$.value.value.getConnections()).toHaveLength(1);

    resolutionFor(TRANSPORT_2).state$.next(
      resolved(sfuConfig("wss://sfu.sample.com")),
    );

    expect(map$.value.epoch).toBe(7);
    expect(map$.value.value.getConnections()).toHaveLength(2);
  });
});

describe("one connection per SFU room and identity", () => {
  test("Gives two homeservers in front of one SFU one connection, from two token requests", async () => {
    tokens.set(keyFor(URL_TRANSPORT), { ...SHARED, jwt: "ours" });
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), { ...SHARED, jwt: "theirs" });
    const { map$ } = createMap(URL_TRANSPORT, [URL_TRANSPORT_ELSEWHERE]);
    await flushPromises();

    expect(resolutions).toHaveLength(2);
    expect(connections).toHaveLength(1);
    expect(connections[0].room.connect).toHaveBeenCalledExactlyOnceWith(
      "wss://sfu.example.org",
      "ours",
    );
    const map = map$.value.value;
    expect(map.getConnections()).toEqual([connections[0].connection]);
    expect(map.getConnectionForTransport(URL_TRANSPORT_ELSEWHERE)).toBe(
      map.getConnectionForTransport(URL_TRANSPORT),
    );
  });

  test.each([
    [
      "identities in the same SFU room",
      sfuConfig(SHARED.url, SHARED.livekitAlias, "someone else"),
    ],
    [
      "SFUs with the same room and identity",
      sfuConfig("wss://sfu.elsewhere.org", "shared room", "me"),
    ],
    [
      "SFU urls that differ by a trailing slash",
      sfuConfig(`${SHARED.url}/`, "shared room", "me"),
    ],
    ["rooms on the same SFU", sfuConfig(SHARED.url, "another room", "me")],
  ])("Keeps two connections for different %s", async (_what, other) => {
    tokens.set(keyFor(URL_TRANSPORT), SHARED);
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), other);
    const { map$ } = createMap(URL_TRANSPORT, [URL_TRANSPORT_ELSEWHERE]);
    await flushPromises();

    expect(map$.value.value.getConnections()).toHaveLength(2);
    for (const { room } of connections)
      expect(room.connect).toHaveBeenCalledOnce();
  });

  test("Connects once where two tokens to one SFU room and identity arrive in the same tick", async () => {
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), "pending");
    tokens.set(keyFor(URL_TRANSPORT_THIRD), "pending");
    createMap(TRANSPORT_1, [URL_TRANSPORT_ELSEWHERE, URL_TRANSPORT_THIRD]);

    resolutionFor(URL_TRANSPORT_ELSEWHERE).state$.next(resolved(SHARED));
    resolutionFor(URL_TRANSPORT_THIRD).state$.next(resolved({ ...SHARED }));
    await flushPromises();

    const shared = connectionTo(SHARED);
    expect(shared).toHaveLength(1);
    expect(shared[0].room.connect).toHaveBeenCalledOnce();
  });

  test("Connects once where two started maps hold tokens to one SFU room and identity", async () => {
    // Whatever creates a connection, the slot lets one through
    tokens.set(keyFor(URL_TRANSPORT), SHARED);
    createMap(URL_TRANSPORT, []);
    createMap(URL_TRANSPORT, []);
    await flushPromises();

    const [first, second] = connectionTo(SHARED);
    expect(first.room.connect).toHaveBeenCalledOnce();
    expect(second.room.connect).not.toHaveBeenCalled();
  });

  test("Opens nothing for a second member's transport that leads to a connection already held", async () => {
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), SHARED);
    tokens.set(keyFor(URL_TRANSPORT_THIRD), "pending");
    const { map$, remoteTransports$ } = createMap(TRANSPORT_1, [
      URL_TRANSPORT_ELSEWHERE,
    ]);
    await flushPromises();
    const [established] = connectionTo(SHARED);

    remoteTransports$.next(
      new Epoch([URL_TRANSPORT_ELSEWHERE, URL_TRANSPORT_THIRD], 1),
    );
    resolutionFor(URL_TRANSPORT_THIRD).state$.next(
      resolved({ ...SHARED, jwt: "third" }),
    );
    await flushPromises();

    expect(connectionTo(SHARED)).toEqual([established]);
    expect(established.room.connect).toHaveBeenCalledOnce();
    expect(established.room.disconnect).not.toHaveBeenCalled();
    expect(
      map$.value.value.getConnectionForTransport(URL_TRANSPORT_THIRD),
    ).toBe(established.connection);
  });

  test("Keeps a shared connection untouched when the member it was opened for leaves, and stops it with the last", async () => {
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), { ...SHARED, jwt: "first" });
    tokens.set(keyFor(URL_TRANSPORT_THIRD), { ...SHARED, jwt: "second" });
    const { map$, remoteTransports$ } = createMap(TRANSPORT_1, [
      URL_TRANSPORT_ELSEWHERE,
      URL_TRANSPORT_THIRD,
    ]);
    await flushPromises();
    const [shared] = connectionTo(SHARED);
    expect(shared.connection.config.jwt).toBe("first");

    remoteTransports$.next(new Epoch([URL_TRANSPORT_THIRD], 1));
    await flushPromises();

    // Still the connection made with the token of the member that left
    expect(connectionTo(SHARED)).toEqual([shared]);
    expect(
      map$.value.value.getConnectionForTransport(URL_TRANSPORT_THIRD),
    ).toBe(shared.connection);
    expect(shared.room.disconnect).not.toHaveBeenCalled();
    expect(shared.room.connect).toHaveBeenCalledOnce();

    remoteTransports$.next(new Epoch([], 2));
    await flushPromises();

    expect(shared.room.disconnect).toHaveBeenCalledOnce();
    expect(map$.value.value.getConnections()).toHaveLength(1);
  });

  test("Keeps the connection we publish on with no other member on it", async () => {
    tokens.set(keyFor(URL_TRANSPORT), SHARED);
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), SHARED);
    const { map$, remoteTransports$ } = createMap(URL_TRANSPORT, [
      URL_TRANSPORT_ELSEWHERE,
    ]);
    await flushPromises();

    remoteTransports$.next(new Epoch([], 1));
    await flushPromises();

    const [ours] = connectionTo(SHARED);
    expect(map$.value.value.getPublisherConnection()).toBe(ours.connection);
    expect(ours.room.disconnect).not.toHaveBeenCalled();
  });
});

describe("our own token and another member's lead to the same connection", () => {
  test("Shares our connection where our token arrived first", async () => {
    tokens.set(keyFor(URL_TRANSPORT), { ...SHARED, jwt: "ours" });
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), "pending");
    const { map$ } = createMap(URL_TRANSPORT, [URL_TRANSPORT_ELSEWHERE]);
    await flushPromises();

    resolutionFor(URL_TRANSPORT_ELSEWHERE).state$.next(
      resolved({ ...SHARED, jwt: "theirs" }),
    );
    await flushPromises();

    const [ours, ...others] = connectionTo(SHARED);
    expect(others).toEqual([]);
    expect(ours.connection.role).toBe("publisher");
    expect(ours.room.connect).toHaveBeenCalledExactlyOnceWith(
      SHARED.url,
      "ours",
    );
    expect(ours.room.disconnect).not.toHaveBeenCalled();
    expect(
      map$.value.value.getConnectionForTransport(URL_TRANSPORT_ELSEWHERE),
    ).toBe(ours.connection);
  });

  test("Replaces the other member's connection with ours where our token arrived second, once theirs has closed", async () => {
    tokens.set(keyFor(URL_TRANSPORT), "pending");
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), { ...SHARED, jwt: "theirs" });
    const { map$ } = createMap(URL_TRANSPORT, [URL_TRANSPORT_ELSEWHERE]);
    await flushPromises();
    const [theirs] = connectionTo(SHARED);
    expect(theirs.connection.role).toBe("subscriber");
    expect(theirs.room.connect).toHaveBeenCalledOnce();
    expect(map$.value.value.getPublisherConnection()).toBeNull();
    const disconnecting = Promise.withResolvers<void>();
    theirs.room.disconnect.mockReturnValue(disconnecting.promise);

    resolutionFor(URL_TRANSPORT).state$.next(
      resolved({ ...SHARED, jwt: "ours" }),
    );
    await flushPromises();

    // Theirs is closing, and ours waits for it without failing
    const ours = connectionTo(SHARED)[1];
    expect(theirs.room.disconnect).toHaveBeenCalledOnce();
    expect(ours.room.connect).not.toHaveBeenCalled();
    expect(ours.connection.state$.value).toEqual({ state: "waitingForSlot" });
    const map = map$.value.value;
    expect(map.getConnections()).toEqual([ours.connection]);
    expect(map.getPublisherConnection()).toBe(ours.connection);
    // The member on the replaced connection is looked up on ours from now on
    expect(map.getConnectionForTransport(URL_TRANSPORT_ELSEWHERE)).toBe(
      ours.connection,
    );
    expect(map.getParticipantsForTransport(URL_TRANSPORT_ELSEWHERE)).toEqual(
      [],
    );

    disconnecting.resolve();
    await flushPromises();

    expect(ours.connection.role).toBe("publisher");
    expect(ours.room.connect).toHaveBeenCalledExactlyOnceWith(
      SHARED.url,
      "ours",
    );
    expect(theirs.room.connect).toHaveBeenCalledOnce();

    setParticipants(ours.room, [participant("them")]);
    expect(
      map$.value.value
        .getParticipantsForTransport(URL_TRANSPORT_ELSEWHERE)
        .map((p) => p.identity),
    ).toEqual(["them"]);
  });

  test("Replaces a connection of theirs that is still connecting", async () => {
    tokens.set(keyFor(URL_TRANSPORT), "pending");
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), SHARED);
    createMap(URL_TRANSPORT, [URL_TRANSPORT_ELSEWHERE]);
    const connecting = Promise.withResolvers<void>();
    const [theirs] = connectionTo(SHARED);
    theirs.room.connect.mockReturnValue(connecting.promise);
    const disconnecting = Promise.withResolvers<void>();
    theirs.room.disconnect.mockReturnValue(disconnecting.promise);
    await flushPromises();

    resolutionFor(URL_TRANSPORT).state$.next(resolved(SHARED));
    await flushPromises();
    const ours = connectionTo(SHARED)[1];
    expect(ours.room.connect).not.toHaveBeenCalled();

    // livekit-client rejects the pending connect when asked to disconnect
    connecting.reject(new Error("Client initiated disconnect"));
    disconnecting.resolve();
    await flushPromises();

    expect(ours.room.connect).toHaveBeenCalledOnce();
    expect(theirs.connection.state$.value).toEqual({ state: "stopped" });
  });
});

describe("a transport without a token", () => {
  test.each([
    ["is still being fetched", { state: "resolving" }],
    [
      "could not be obtained",
      { state: "error", error: new MatrixRTCError("no token") },
    ],
  ] as [string, ResolutionState][])(
    "Has no connection and no participants while its token %s, whoever a connection we hold sees",
    async (_what, state) => {
      tokens.set(keyFor(URL_TRANSPORT), SHARED);
      tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), "pending");
      const { map$ } = createMap(URL_TRANSPORT, [URL_TRANSPORT_ELSEWHERE]);
      resolutionFor(URL_TRANSPORT_ELSEWHERE).state$.next(state);
      await flushPromises();

      // Their participant sits in the very room we are connected to
      const [ours] = connectionTo(SHARED);
      setParticipants(ours.room, [participant("them")]);

      const map = map$.value.value;
      expect(map.getParticipantsForTransport(URL_TRANSPORT)).toHaveLength(1);
      expect(map.getConnectionForTransport(URL_TRANSPORT_ELSEWHERE)).toBeNull();
      expect(map.getParticipantsForTransport(URL_TRANSPORT_ELSEWHERE)).toEqual(
        [],
      );
      expect(connections).toHaveLength(1);
    },
  );

  test("Reaches the shared connection once its own token arrives", async () => {
    tokens.set(keyFor(URL_TRANSPORT), SHARED);
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), "pending");
    const { map$ } = createMap(URL_TRANSPORT, [URL_TRANSPORT_ELSEWHERE]);
    await flushPromises();
    const [ours] = connectionTo(SHARED);
    setParticipants(ours.room, [participant("them")]);

    resolutionFor(URL_TRANSPORT_ELSEWHERE).state$.next(resolved(SHARED));

    const map = map$.value.value;
    expect(map.getConnectionForTransport(URL_TRANSPORT_ELSEWHERE)).toBe(
      ours.connection,
    );
    expect(
      map
        .getParticipantsForTransport(URL_TRANSPORT_ELSEWHERE)
        .map((p) => p.identity),
    ).toEqual(["them"]);
  });
});

describe("a rebuilt map", () => {
  test("Has its tokens pass the same check: its connection waits for the old map's to close", async () => {
    tokens.set(keyFor(URL_AND_SERVICE_URL_TRANSPORT), SHARED);
    const oldScope = new ObservableScope();
    createMap(URL_AND_SERVICE_URL_TRANSPORT, [], true, oldScope);
    await flushPromises();
    const [old] = connectionTo(SHARED);
    const disconnecting = Promise.withResolvers<void>();
    old.room.disconnect.mockReturnValue(disconnecting.promise);

    // As after the client-server API turned out missing: new tokens, a new map
    createMap(URL_AND_SERVICE_URL_TRANSPORT, [], false);
    oldScope.end();
    await flushPromises();
    const rebuilt = connectionTo(SHARED)[1];
    expect(resolutions).toHaveLength(2);
    expect(rebuilt.room.connect).not.toHaveBeenCalled();

    disconnecting.resolve();
    await flushPromises();
    expect(rebuilt.room.connect).toHaveBeenCalledOnce();
  });
});

describe("a connection the SFU closed for a duplicate identity", () => {
  async function evictedSubscriber(): Promise<{
    map$: Behavior<Epoch<ConnectionMap>>;
    remoteTransports$: BehaviorSubject<Epoch<TransportLocator[]>>;
    evicted: CreatedConnection;
  }> {
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), SHARED);
    tokens.set(keyFor(URL_TRANSPORT_THIRD), SHARED);
    const created = createMap(TRANSPORT_1, [URL_TRANSPORT_ELSEWHERE]);
    await flushPromises();
    const [evicted] = connectionTo(SHARED);
    evicted.room.emit(
      RoomEvent.Disconnected,
      DisconnectReason.DUPLICATE_IDENTITY,
    );
    return { ...created, evicted };
  }

  const failed = {
    state: "error",
    error: expect.any(DuplicateIdentityError),
  };

  test("Is not reconnected or replaced while members are on it, and leaves the other connections alone", async () => {
    const { map$, evicted } = await evictedSubscriber();
    await flushPromises();

    expect(evicted.connection.state$.value).toEqual(failed);
    expect(evicted.room.connect).toHaveBeenCalledOnce();
    expect(connectionTo(SHARED)).toEqual([evicted]);
    const map = map$.value.value;
    expect(map.getConnectionForTransport(URL_TRANSPORT_ELSEWHERE)).toBe(
      evicted.connection,
    );
    const publisher = map.getPublisherConnection()!;
    expect(publisher.state$.value.state).toBe("authenticated");
  });

  test("Is not connected for a member who joins later on another transport that leads to it", async () => {
    const { map$, remoteTransports$, evicted } = await evictedSubscriber();

    remoteTransports$.next(
      new Epoch([URL_TRANSPORT_ELSEWHERE, URL_TRANSPORT_THIRD], 1),
    );
    await flushPromises();

    expect(connectionTo(SHARED)).toEqual([evicted]);
    expect(evicted.room.connect).toHaveBeenCalledOnce();
    expect(
      map$.value.value.getConnectionForTransport(URL_TRANSPORT_THIRD),
    ).toBe(evicted.connection);
  });

  test("Is not connected again once every member on it has left and one returns", async () => {
    const { map$, remoteTransports$, evicted } = await evictedSubscriber();
    remoteTransports$.next(new Epoch([], 1));
    await flushPromises();
    expect(evicted.connection.state$.value).toEqual({ state: "stopped" });

    remoteTransports$.next(new Epoch([URL_TRANSPORT_THIRD], 2));
    await flushPromises();

    const [, later] = connectionTo(SHARED);
    expect(later.room.connect).not.toHaveBeenCalled();
    expect(later.connection.state$.value).toEqual(failed);
    expect(
      map$.value.value.getParticipantsForTransport(URL_TRANSPORT_THIRD),
    ).toEqual([]);
  });

  test("Is not connected again by a rebuilt map", async () => {
    await evictedSubscriber();
    testScope.end();
    await flushPromises();

    testScope = new ObservableScope();
    createMap(TRANSPORT_1, [URL_TRANSPORT_ELSEWHERE]);
    await flushPromises();

    const [, rebuilt] = connectionTo(SHARED);
    expect(rebuilt.room.connect).not.toHaveBeenCalled();
    expect(rebuilt.connection.state$.value).toEqual(failed);
  });

  test("Fails the connection we publish on where it is the one evicted", async () => {
    tokens.set(keyFor(URL_TRANSPORT), SHARED);
    tokens.set(keyFor(URL_TRANSPORT_ELSEWHERE), SHARED);
    const { map$ } = createMap(URL_TRANSPORT, [URL_TRANSPORT_ELSEWHERE]);
    await flushPromises();
    const [ours] = connectionTo(SHARED);

    ours.room.emit(RoomEvent.Disconnected, DisconnectReason.DUPLICATE_IDENTITY);
    await flushPromises();

    expect(map$.value.value.getPublisherConnection()?.state$.value).toEqual(
      failed,
    );
    expect(connectionTo(SHARED)).toEqual([ours]);
    expect(ours.room.connect).toHaveBeenCalledOnce();
  });
});

describe("participants", () => {
  test("Should report connections with the remote participants", async () => {
    const { map$ } = createMap(TRANSPORT_1, [TRANSPORT_1, TRANSPORT_2]);
    await flushPromises();
    const room = (transport: TransportLocator): MockedObject<LivekitRoom> => {
      const connection = map$.value.value.getConnectionForTransport(transport);
      return connections.find((c) => c.connection === connection)!.room;
    };
    const identities = (transport: TransportLocator): string[] =>
      map$.value.value
        .getParticipantsForTransport(transport)
        .map((p) => p.identity);

    expect(map$.value.value.getConnections().length).toBe(2);
    expect(identities(TRANSPORT_1)).toEqual([]);
    expect(identities(TRANSPORT_2)).toEqual([]);

    setParticipants(room(TRANSPORT_1), [participant("user1A")]);
    expect(identities(TRANSPORT_1)).toEqual(["user1A"]);
    expect(identities(TRANSPORT_2)).toEqual([]);

    setParticipants(room(TRANSPORT_2), [participant("user2A")]);
    expect(identities(TRANSPORT_1)).toEqual(["user1A"]);
    expect(identities(TRANSPORT_2)).toEqual(["user2A"]);

    setParticipants(room(TRANSPORT_1), [
      participant("user1A"),
      participant("user1B"),
    ]);
    expect(identities(TRANSPORT_1)).toEqual(["user1A", "user1B"]);
    expect(identities(TRANSPORT_2)).toEqual(["user2A"]);
    expect(map$.value.value.getConnections().length).toBe(2);
  });
});

describe("ConnectionMap", () => {
  const connection = (role: string, config: SFUConfig): Connection =>
    ({ role, config, key: resolvedKey(config) }) as unknown as Connection;
  const resolution = (
    role: ConnectionRole,
    locator: TransportLocator,
  ): TransportResolution =>
    ({ role, locator }) as unknown as TransportResolution;

  test("hands out the connection we publish on, if any", () => {
    const data = new ConnectionMap(true);
    expect(data.getPublisherConnection()).toBeNull();

    const publisher = connection("publisher", sfuConfig("wss://ours"));
    data.add(connection("subscriber", sfuConfig("wss://theirs")), []);
    data.add(publisher, []);
    expect(data.getPublisherConnection()).toBe(publisher);
  });

  test("hands out the token request for the transport we publish on, if any", () => {
    const data = new ConnectionMap(true);
    expect(data.getLocalResolution()).toBeNull();

    const local = resolution("publisher", TRANSPORT_1);
    data.addResolution(resolution("subscriber", TRANSPORT_2), {
      state: "resolving",
    });
    data.addResolution(local, { state: "resolving" });
    expect(data.getLocalResolution()).toEqual({
      resolution: local,
      state: { state: "resolving" },
    });
    expect(data.getResolutions()).toHaveLength(2);
  });

  test("finds a transport's connection through what its token led to", () => {
    const data = new ConnectionMap(true);
    const shared = connection("subscriber", SHARED);
    data.add(shared, [participant("them")]);
    data.addResolution(
      resolution("subscriber", URL_TRANSPORT),
      resolved({ ...SHARED, jwt: "another token" }),
    );
    data.addResolution(resolution("subscriber", URL_TRANSPORT_ELSEWHERE), {
      state: "resolving",
    });

    expect(data.getConnection(shared.key)).toBe(shared);
    expect(data.getConnectionForTransport(URL_TRANSPORT)).toBe(shared);
    expect(data.getParticipantsForTransport(URL_TRANSPORT)).toHaveLength(1);
    // Same SFU, but nothing says yet that it leads to the same room
    expect(data.getConnectionForTransport(URL_TRANSPORT_ELSEWHERE)).toBeNull();
    expect(data.getParticipantsForTransport(URL_TRANSPORT_ELSEWHERE)).toEqual(
      [],
    );
    // A transport nobody asked a token for
    expect(data.getConnectionForTransport(TRANSPORT_2)).toBeNull();
  });
});
