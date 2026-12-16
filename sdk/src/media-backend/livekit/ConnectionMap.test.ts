/*
Copyright 2025-2026 Element Creations Ltd.
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type RemoteParticipant } from "livekit-client";
import { logger } from "matrix-js-sdk/lib/logger";
import { BehaviorSubject } from "rxjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DuplicateIdentityError, MatrixRTCError } from "../../errors";
import { type Behavior } from "../../reactive/Behavior";
import { Epoch, type ObservableScope } from "../../reactive/ObservableScope";
import { flushPromises, testScope } from "../../utils/test";
import { type SFUConfig, type TransportLocator } from "./auth";
import { sfuRoomKey } from "./auth/types";
import { type Connection, type ConnectionState } from "./Connection";
import { type ConnectionFactory } from "./ConnectionFactory";
import { ConnectionMap, createConnectionMap$ } from "./ConnectionMap";
import {
  ResolvedTransportMap,
  type TransportResolution,
  type TransportResolutionState,
} from "./ResolvedTransports";
import { connectionTo, exampleSfuConfig, mockRemoteParticipant } from "./test";

const url = "wss://sfu.example.org";
const OURS: TransportLocator = {
  transport: { type: "livekit", url },
  serverName: "example.org",
};
/** Another homeserver in front of the SFU we publish on. */
const SAME_SFU_ELSEWHERE: TransportLocator = {
  transport: OURS.transport,
  serverName: "elsewhere.org",
};
const OTHER_SFU: TransportLocator = {
  transport: { type: "livekit", url: "wss://sfu.sample.com" },
  serverName: "sample.com",
};

const ourConfig: SFUConfig = { ...exampleSfuConfig(url), jwt: "ours" };
/** A token for the room we publish in, fetched through another homeserver. */
const theirConfigForOurRoom: SFUConfig = { ...ourConfig, jwt: "theirs" };
const otherConfig = exampleSfuConfig("wss://sfu.sample.com");

const resolved = (config: SFUConfig): TransportResolutionState => ({
  state: "resolved",
  config,
  key: sfuRoomKey(config),
});
const resolving: TransportResolutionState = { state: "resolving" };

/** The resolved transports at one moment: ours, and the remote ones given. */
function transports(
  ...remote: [TransportLocator, TransportResolutionState][]
): ResolvedTransportMap {
  const local: TransportResolution = {
    locator: OURS,
    local: true,
    state: resolved(ourConfig),
  };
  return new ResolvedTransportMap(
    local,
    remote.map(([locator, state]) => ({ locator, local: false, state })),
  );
}

interface Created {
  connection: Connection;
  config: SFUConfig;
  participants$: BehaviorSubject<RemoteParticipant[]>;
  state$: BehaviorSubject<ConnectionState>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  fail: ReturnType<typeof vi.fn>;
}

/** Every connection the factory was asked for, the stopped ones included. */
let created: Created[];
const factory: ConnectionFactory = {
  createConnection: (
    _scope: ObservableScope,
    config: SFUConfig,
  ): Connection => {
    const participants$ = new BehaviorSubject<RemoteParticipant[]>([]);
    const start = vi.fn(async () => Promise.resolve());
    const stop = vi.fn(async () => Promise.resolve());
    const fail = vi.fn();
    const state$ = new BehaviorSubject<ConnectionState>({
      state: "initialized",
    });
    const connection = {
      ...connectionTo(config),
      remoteParticipants$: participants$,
      state$,
      start,
      stop,
      fail,
    } as unknown as Connection;
    created.push({
      connection,
      config,
      participants$,
      state$,
      start,
      stop,
      fail,
    });
    return connection;
  },
};

beforeEach(() => {
  created = [];
});

function create(initial: ResolvedTransportMap): {
  resolvedTransports$: BehaviorSubject<Epoch<ResolvedTransportMap>>;
  map$: Behavior<Epoch<ConnectionMap>>;
} {
  const resolvedTransports$ = new BehaviorSubject(new Epoch(initial, 0));
  const map$ = createConnectionMap$({
    scope: testScope(),
    connectionFactory: factory,
    resolvedTransports$,
    logger,
  });
  return { resolvedTransports$, map$ };
}

describe("createConnectionMap$", () => {
  it("connects to the room we publish in with our own token, and starts the connection", () => {
    const { map$ } = create(transports());

    expect(created).toHaveLength(1);
    expect(created[0].config).toBe(ourConfig);
    expect(created[0].start).toHaveBeenCalledOnce();
    expect(map$.value.value.getConnections()).toEqual([created[0].connection]);
    expect(map$.value.value.getPublisherConnection()).toBe(
      created[0].connection,
    );
  });

  it("makes no connection for a transport whose token is not in hand", () => {
    const { map$ } = create(
      transports(
        [SAME_SFU_ELSEWHERE, resolving],
        [OTHER_SFU, { state: "error", error: new MatrixRTCError("refused") }],
      ),
    );

    expect(created).toHaveLength(1);
    expect(map$.value.value.getConnectionForTransport(SAME_SFU_ELSEWHERE)).toBe(
      null,
    );
    expect(map$.value.value.getConnectionForTransport(OTHER_SFU)).toBeNull();
  });

  it("connects once to a room that two homeservers' tokens lead to, with our token", () => {
    const { map$, resolvedTransports$ } = create(
      transports([SAME_SFU_ELSEWHERE, resolving]),
    );

    resolvedTransports$.next(
      new Epoch(
        transports([SAME_SFU_ELSEWHERE, resolved(theirConfigForOurRoom)]),
        1,
      ),
    );

    // The member on the other homeserver is carried by the connection we hold
    expect(created).toHaveLength(1);
    expect(created[0].config).toBe(ourConfig);
    expect(created[0].start).toHaveBeenCalledOnce();
    expect(created[0].stop).not.toHaveBeenCalled();
    expect(map$.value.epoch).toBe(1);
    expect(map$.value.value.getConnectionForTransport(SAME_SFU_ELSEWHERE)).toBe(
      created[0].connection,
    );
  });

  it("connects once to a room whatever identities its tokens carry", () => {
    // The JWT service names us differently as a publisher and as a subscriber
    create(
      transports([
        SAME_SFU_ELSEWHERE,
        resolved({ ...ourConfig, jwt: "theirs", livekitIdentity: "hashed" }),
      ]),
    );

    expect(created).toHaveLength(1);
    expect(created[0].config).toBe(ourConfig);
  });

  it.each([
    ["another SFU", otherConfig],
    ["another room on our SFU", exampleSfuConfig(url, "another room")],
  ])("connects separately to %s", (_name, config) => {
    const { map$ } = create(transports([OTHER_SFU, resolved(config)]));

    expect(created.map((c) => c.config)).toEqual([ourConfig, config]);
    expect(map$.value.value.getConnections()).toHaveLength(2);
    expect(map$.value.value.getConnectionForTransport(OTHER_SFU)).toBe(
      created[1].connection,
    );
    // Ours stays the one we publish on
    expect(map$.value.value.getPublisherConnection()).toBe(
      created[0].connection,
    );
  });

  it("keeps a shared connection until the last transport leading to it is gone", () => {
    const elsewhereToo: TransportLocator = {
      transport: OTHER_SFU.transport,
      serverName: "elsewhere.org",
    };
    const first = resolved(otherConfig);
    const second = resolved({ ...otherConfig, jwt: "second" });
    const { map$, resolvedTransports$ } = create(
      transports([OTHER_SFU, first], [elsewhereToo, second]),
    );
    const shared = created[1];
    expect(created).toHaveLength(2);
    expect(shared.config).toBe(otherConfig);

    // The transport whose token the connection was made with leaves
    resolvedTransports$.next(new Epoch(transports([elsewhereToo, second]), 1));
    expect(created).toHaveLength(2);
    expect(shared.stop).not.toHaveBeenCalled();
    expect(map$.value.value.getConnectionForTransport(elsewhereToo)).toBe(
      shared.connection,
    );

    resolvedTransports$.next(new Epoch(transports(), 2));
    expect(shared.stop).toHaveBeenCalledOnce();
    expect(map$.value.value.getConnections()).toEqual([created[0].connection]);
  });

  it("reports the participants each connection sees, by the transport that leads to it", () => {
    const { map$ } = create(transports([OTHER_SFU, resolved(otherConfig)]));
    const alice = mockRemoteParticipant({ identity: "alice" });
    const bob = mockRemoteParticipant({ identity: "bob" });

    created[0].participants$.next([alice]);
    created[1].participants$.next([bob]);

    expect(map$.value.value.getParticipantsForTransport(OURS)).toEqual([alice]);
    expect(map$.value.value.getParticipantsForTransport(OTHER_SFU)).toEqual([
      bob,
    ]);
  });

  it("does not hand out participants for a transport without a token, wherever they are seen", () => {
    const { map$ } = create(transports([SAME_SFU_ELSEWHERE, resolving]));

    // Nothing says yet that the room we hold is the one that transport leads to
    created[0].participants$.next([mockRemoteParticipant({ identity: "bob" })]);

    expect(
      map$.value.value.getParticipantsForTransport(SAME_SFU_ELSEWHERE),
    ).toEqual([]);
  });
});

describe("a room that is left and led to again", () => {
  const withOther = (): ResolvedTransportMap =>
    transports([OTHER_SFU, resolved(otherConfig)]);

  it("is joined again only once the connection it had has disconnected", async () => {
    const { resolvedTransports$ } = create(withOther());
    const disconnected = Promise.withResolvers<void>();
    created[1].stop.mockReturnValue(disconnected.promise);

    resolvedTransports$.next(new Epoch(transports(), 1));
    resolvedTransports$.next(new Epoch(withOther(), 2));
    await flushPromises();
    // A join of the old connection may still be on its way to the SFU
    expect(created[2].start).not.toHaveBeenCalled();

    disconnected.resolve();
    await flushPromises();
    expect(created[2].start).toHaveBeenCalledOnce();
  });

  it("is not joined by a connection that was dropped while it waited", async () => {
    const { resolvedTransports$ } = create(withOther());
    const disconnected = Promise.withResolvers<void>();
    created[1].stop.mockReturnValue(disconnected.promise);

    resolvedTransports$.next(new Epoch(transports(), 1));
    resolvedTransports$.next(new Epoch(withOther(), 2));
    resolvedTransports$.next(new Epoch(transports(), 3));
    disconnected.resolve();
    await flushPromises();

    expect(created[2].start).not.toHaveBeenCalled();
  });
});

describe("a room the SFU evicted us from", () => {
  const withOther = (): ResolvedTransportMap =>
    transports([OTHER_SFU, resolved(otherConfig)]);

  it("is not joined again for as long as the map lives, whoever leads to it later", () => {
    const { map$, resolvedTransports$ } = create(withOther());
    created[1].state$.next({
      state: "error",
      error: new DuplicateIdentityError(),
    });

    // Everyone on it leaves, and someone comes back
    resolvedTransports$.next(new Epoch(transports(), 1));
    resolvedTransports$.next(new Epoch(withOther(), 2));

    expect(created).toHaveLength(3);
    expect(created[2].fail).toHaveBeenCalledExactlyOnceWith(
      expect.any(DuplicateIdentityError),
    );
    expect(created[2].start).not.toHaveBeenCalled();
    // The transport still reads off that connection, so its members show its error
    expect(map$.value.value.getConnectionForTransport(OTHER_SFU)).toBe(
      created[2].connection,
    );
  });

  it("is joined again after any other failure", async () => {
    const { resolvedTransports$ } = create(withOther());
    created[1].state$.next({
      state: "error",
      error: new MatrixRTCError("no capacity"),
    });

    resolvedTransports$.next(new Epoch(transports(), 1));
    resolvedTransports$.next(new Epoch(withOther(), 2));
    await flushPromises();

    expect(created[2].fail).not.toHaveBeenCalled();
    expect(created[2].start).toHaveBeenCalledOnce();
  });

  it("leaves the other rooms alone", () => {
    create(withOther());
    created[1].state$.next({
      state: "error",
      error: new DuplicateIdentityError(),
    });

    expect(created[0].fail).not.toHaveBeenCalled();
    expect(created[0].stop).not.toHaveBeenCalled();
  });
});

describe("ConnectionMap", () => {
  it("holds nothing while the local transport is not resolved", () => {
    const map = new ConnectionMap();
    expect(map.getConnections()).toEqual([]);
    expect(map.getPublisherConnection()).toBeNull();
    expect(map.getConnectionForTransport(OURS)).toBeNull();
    expect(map.getParticipantsForTransport(OURS)).toEqual([]);
  });
});
