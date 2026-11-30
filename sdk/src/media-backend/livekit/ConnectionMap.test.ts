/*
Copyright 2025 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { BehaviorSubject } from "rxjs";
import { type UnstableLivekitTransport } from "matrix-js-sdk/lib/matrixrtc";
import { type RemoteParticipant } from "livekit-client";
import { logger } from "matrix-js-sdk/lib/logger";

import {
  Epoch,
  mapEpoch,
  ObservableScope,
} from "../../reactive/ObservableScope";
import {
  createConnectionMap$,
  ConnectionMap,
  keyFor,
} from "./ConnectionMap.ts";
import { type ConnectionFactory } from "./ConnectionFactory.ts";
import { type Connection } from "./Connection.ts";
import { ownMemberMock, withTestScheduler } from "../../utils/test";
import { constant, type Behavior } from "../../reactive/Behavior";
import { chooseAuthFlow, type TransportLocator } from "./auth";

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

function findConnection(
  transport: TransportLocator,
  connections: Connection[],
): Connection | undefined {
  const key = keyFor(transport);
  return connections.find((c) => keyFor(c) === key);
}

let fakeConnectionFactory: ConnectionFactory;
let testScope: ObservableScope;

// Can be useful to track all created connections in tests, even the disposed ones
let allCreatedConnections: Connection[];

beforeEach(() => {
  testScope = new ObservableScope();
  allCreatedConnections = [];
  fakeConnectionFactory = {} as unknown as ConnectionFactory;
  vi.mocked(fakeConnectionFactory).createConnection = vi
    .fn()
    .mockImplementation(
      (
        scope: ObservableScope,
        _role: unknown,
        transport: UnstableLivekitTransport,
        serverName: string,
      ) => {
        const mockConnection = {
          transport,
          serverName,
          remoteParticipants$: new BehaviorSubject([]),
        } as unknown as Connection;
        vi.mocked(mockConnection).start = vi.fn();
        vi.mocked(mockConnection).stop = vi.fn();
        // Tie the connection's lifecycle to the scope to test scope lifecycle management
        scope.onEnd(() => {
          void mockConnection.stop();
        });
        allCreatedConnections.push(mockConnection);
        return mockConnection;
      },
    );
});

afterEach(() => {
  testScope.end();
});

describe("connections$ stream", () => {
  test("Should create and start new connections for each transports", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const connectionMap$ = createConnectionMap$({
        scope: testScope,
        connectionFactory: fakeConnectionFactory,
        localTransport: TRANSPORT_1,
        remoteTransports$: behavior("a", {
          a: new Epoch([TRANSPORT_1, TRANSPORT_2], 0),
        }),
        logger: logger,
        ownMembershipIdentity: ownMemberMock,
      });

      expectObservable(
        connectionMap$.pipe(mapEpoch((d) => d.getConnections())),
      ).toBe("a", {
        a: expect.toSatisfy((e: Epoch<Connection[]>) => {
          const connections = e.value;
          expect(connections.length).toBe(2);

          expect(
            vi.mocked(fakeConnectionFactory).createConnection,
          ).toHaveBeenCalledTimes(2);

          const conn1 = findConnection(TRANSPORT_1, connections);
          expect(conn1).toBeDefined();
          expect(conn1!.start).toHaveBeenCalled();

          const conn2 = findConnection(TRANSPORT_2, connections);
          expect(conn2).toBeDefined();
          expect(conn2!.start).toHaveBeenCalled();
          return true;
        }),
      });
    });
  });

  test("Tags the local transport as the publisher and the rest as subscribers", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const connectionMap$ = createConnectionMap$({
        scope: testScope,
        connectionFactory: fakeConnectionFactory,
        localTransport: TRANSPORT_1,
        remoteTransports$: behavior("a", {
          a: new Epoch([TRANSPORT_2], 0),
        }),
        logger: logger,
        ownMembershipIdentity: ownMemberMock,
      });

      expectObservable(connectionMap$).toBe("a", {
        a: expect.toSatisfy(() => {
          const { createConnection } = vi.mocked(fakeConnectionFactory);
          expect(createConnection).toHaveBeenCalledWith(
            expect.anything(),
            "publisher",
            TRANSPORT_1.transport,
            TRANSPORT_1.serverName,
            chooseAuthFlow(TRANSPORT_1.transport),
            ownMemberMock,
            expect.anything(),
          );
          expect(createConnection).toHaveBeenCalledWith(
            expect.anything(),
            "subscriber",
            TRANSPORT_2.transport,
            TRANSPORT_2.serverName,
            chooseAuthFlow(TRANSPORT_2.transport),
            ownMemberMock,
            expect.anything(),
          );
          return true;
        }),
      });
    });
  });

  test("Shares one connection between homeservers advertising the same JWT service", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const sameServiceElsewhere: TransportLocator = {
        transport: TRANSPORT_1.transport,
        serverName: "elsewhere.org",
      };
      const connectionMap$ = createConnectionMap$({
        scope: testScope,
        connectionFactory: fakeConnectionFactory,
        localTransport: TRANSPORT_1,
        remoteTransports$: behavior("a", {
          a: new Epoch([sameServiceElsewhere], 0),
        }),
        logger: logger,
        ownMembershipIdentity: ownMemberMock,
      });

      expectObservable(
        connectionMap$.pipe(mapEpoch((d) => d.getConnections())),
      ).toBe("a", {
        a: expect.toSatisfy((e: Epoch<Connection[]>) => {
          expect(e.value.length).toBe(1);
          // The JWT service is reached directly, so the server name plays no
          // part and the local locator, which came first, is the one used
          expect(
            vi.mocked(fakeConnectionFactory).createConnection,
          ).toHaveBeenCalledExactlyOnceWith(
            expect.anything(),
            "publisher",
            TRANSPORT_1.transport,
            "example.org",
            expect.anything(),
            expect.anything(),
            expect.anything(),
          );
          return true;
        }),
      });
    });
  });

  test("Keeps one connection per homeserver for url transports", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const urlTransport: TransportLocator = {
        transport: { type: "livekit", url: "wss://sfu.example.org" },
        serverName: "example.org",
      };
      const sameUrlElsewhere: TransportLocator = {
        transport: urlTransport.transport,
        serverName: "elsewhere.org",
      };
      const connectionMap$ = createConnectionMap$({
        scope: testScope,
        connectionFactory: fakeConnectionFactory,
        localTransport: urlTransport,
        remoteTransports$: behavior("a", {
          a: new Epoch([sameUrlElsewhere], 0),
        }),
        logger: logger,
        ownMembershipIdentity: ownMemberMock,
      });

      expectObservable(
        connectionMap$.pipe(mapEpoch((d) => d.getConnections())),
      ).toBe("a", {
        a: expect.toSatisfy((e: Epoch<Connection[]>) => {
          // Our homeserver asks the named server for the token, so each
          // server name needs its own connection
          expect(e.value.length).toBe(2);
          expect(findConnection(urlTransport, e.value)).toBeDefined();
          expect(findConnection(sameUrlElsewhere, e.value)).toBeDefined();
          return true;
        }),
      });
    });
  });

  test("Shares connection between local livekit_service_url transport and remote url + livekit_service_url transport", () => {
    withTestScheduler(({ behavior, expectObservable, scope }) => {
      const serviceUrlTransport: TransportLocator = {
        transport: {
          type: "livekit",
          livekit_service_url: "https://jwt.example.org",
        },
        serverName: "example.org",
      };
      const urlAndServiceUrlTransport: TransportLocator = {
        transport: {
          type: "livekit",
          livekit_service_url: "https://jwt.example.org",
          url: "wss://sfu.elsewhere.org",
        },
        // Should pass even if local server != remote server
        serverName: "elsewhere.org",
      };
      const connectionMap$ = createConnectionMap$({
        scope,
        connectionFactory: fakeConnectionFactory,
        localTransport: serviceUrlTransport,
        remoteTransports$: constant(new Epoch([urlAndServiceUrlTransport])),
        logger,
        ownMembershipIdentity: ownMemberMock,
      });

      expectObservable(
        connectionMap$.pipe(mapEpoch((d) => d.getConnections())),
      ).toBe("a", {
        a: expect.toSatisfy(({ value: cs }: Epoch<Connection[]>) => {
          // One connection total, since local and remote connections are shared
          expect(cs.length).toBe(1);
          expect(findConnection(serviceUrlTransport, cs)).toBeDefined();
          expect(findConnection(serviceUrlTransport, cs)).toBe(
            findConnection(urlAndServiceUrlTransport, cs),
          );
          return true;
        }),
      });
    });
  });

  test("Shares connection between remote livekit_service_url transport and remote url + livekit_service_url transport", () => {
    withTestScheduler(({ behavior, expectObservable, scope }) => {
      const serviceUrlTransport: TransportLocator = {
        transport: {
          type: "livekit",
          livekit_service_url: "https://jwt.example.org",
        },
        serverName: "example.org",
      };
      const urlAndServiceUrlTransport: TransportLocator = {
        transport: {
          type: "livekit",
          livekit_service_url: "https://jwt.example.org",
          url: "wss://sfu.elsewhere.org",
        },
        // Should pass even if local server != remote server
        serverName: "elsewhere.org",
      };
      const connectionMap$ = createConnectionMap$({
        scope,
        connectionFactory: fakeConnectionFactory,
        localTransport: TRANSPORT_2,
        remoteTransports$: constant(
          new Epoch([serviceUrlTransport, urlAndServiceUrlTransport]),
        ),
        logger,
        ownMembershipIdentity: ownMemberMock,
      });

      expectObservable(
        connectionMap$.pipe(mapEpoch((d) => d.getConnections())),
      ).toBe("a", {
        a: expect.toSatisfy(({ value: cs }: Epoch<Connection[]>) => {
          // Two connections total: a local connection and a shared remote connection
          expect(cs.length).toBe(2);
          expect(findConnection(serviceUrlTransport, cs)).toBeDefined();
          expect(findConnection(serviceUrlTransport, cs)).toBe(
            findConnection(urlAndServiceUrlTransport, cs),
          );
          return true;
        }),
      });
    });
  });

  test("Should start connection only once", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const connectionMap$ = createConnectionMap$({
        scope: testScope,
        connectionFactory: fakeConnectionFactory,
        localTransport: TRANSPORT_1,
        remoteTransports$: behavior("abcdef", {
          a: new Epoch([TRANSPORT_1], 0),
          b: new Epoch([TRANSPORT_1], 1),
          c: new Epoch([TRANSPORT_1], 2),
          d: new Epoch([TRANSPORT_1], 3),
          e: new Epoch([TRANSPORT_1], 4),
          f: new Epoch([TRANSPORT_1, TRANSPORT_2], 5),
        }),
        logger: logger,
        ownMembershipIdentity: ownMemberMock,
      });

      expectObservable(
        connectionMap$.pipe(mapEpoch((d) => d.getConnections())),
      ).toBe("xxxxxa", {
        x: expect.anything(),
        a: expect.toSatisfy((e: Epoch<Connection[]>) => {
          const connections = e.value;

          expect(connections.length).toBe(2);
          expect(
            vi.mocked(fakeConnectionFactory).createConnection,
          ).toHaveBeenCalledTimes(2);

          const conn2 = findConnection(TRANSPORT_2, connections);
          expect(conn2).toBeDefined();

          const conn1 = findConnection(TRANSPORT_1, connections);
          expect(conn1).toBeDefined();
          expect(conn1!.start).toHaveBeenCalledOnce();

          return true;
        }),
      });
    });
  });

  test("Should cleanup connections when not needed anymore", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const connectionMap$ = createConnectionMap$({
        scope: testScope,
        connectionFactory: fakeConnectionFactory,
        localTransport: TRANSPORT_1,
        remoteTransports$: behavior("abc", {
          a: new Epoch([TRANSPORT_1], 0),
          b: new Epoch([TRANSPORT_1, TRANSPORT_2], 1),
          c: new Epoch([TRANSPORT_1], 2),
        }),
        logger: logger,
        ownMembershipIdentity: ownMemberMock,
      });

      expectObservable(
        connectionMap$.pipe(mapEpoch((d) => d.getConnections())),
      ).toBe("xab", {
        x: expect.anything(),
        a: expect.toSatisfy((e: Epoch<Connection[]>) => {
          const connections = e.value;
          expect(connections.length).toBe(2);
          return true;
        }),
        b: expect.toSatisfy((e: Epoch<Connection[]>) => {
          const connections = e.value;

          expect(connections.length).toBe(1);
          // The second connection should have been stopped has it is no longer needed.
          const connection2 = findConnection(
            TRANSPORT_2,
            allCreatedConnections,
          );
          expect(connection2).toBeDefined();
          expect(connection2!.stop).toHaveBeenCalled();

          // The first connection should still be active
          const conn1 = connections[0];
          expect(conn1.stop).not.toHaveBeenCalledOnce();

          return true;
        }),
      });
    });
  });
});

describe("ConnectionMap", () => {
  test("hands out the connection we publish on, if any", () => {
    const connection = (role: string, locator: TransportLocator): Connection =>
      ({ role, ...locator }) as unknown as Connection;
    const data = new ConnectionMap();
    expect(data.getPublisherConnection()).toBeNull();

    const publisher = connection("publisher", TRANSPORT_1);
    data.add(connection("subscriber", TRANSPORT_2), []);
    data.add(publisher, []);
    expect(data.getPublisherConnection()).toBe(publisher);
  });

  test("warns when a second connection to the same URL is merged", () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const data = new ConnectionMap(logger);
    const connection = TRANSPORT_1 as unknown as Connection;
    const p = (identity: string): RemoteParticipant =>
      ({ identity }) as unknown as RemoteParticipant;
    data.add(connection, [p("a")]);
    data.add({ ...connection } as Connection, [p("b")]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'second connection to ["openID","https://lk.example.org"]: existing [a], adding [b]',
      ),
    );
    expect(data.getParticipantsForTransport(TRANSPORT_1)).toHaveLength(2);
  });
});

describe("connectionMap$", () => {
  // Used in test to control fake connections' remoteParticipants$ streams
  let fakeRemoteParticipantsStreams: Map<string, Behavior<RemoteParticipant[]>>;

  beforeEach(() => {
    fakeRemoteParticipantsStreams = new Map();

    function getRemoteParticipantsFor(
      transport: TransportLocator,
    ): Behavior<RemoteParticipant[]> {
      return (
        fakeRemoteParticipantsStreams.get(keyFor(transport)) ??
        new BehaviorSubject([])
      );
    }

    // need a more advanced fake connection factory
    vi.mocked(fakeConnectionFactory).createConnection = vi
      .fn()
      .mockImplementation(
        (
          scope: ObservableScope,
          _role: unknown,
          transport: UnstableLivekitTransport,
          serverName: string,
        ) => {
          const fakeRemoteParticipants$ = new BehaviorSubject<
            RemoteParticipant[]
          >([]);
          const mockConnection = {
            transport,
            serverName,
            remoteParticipants$: getRemoteParticipantsFor({
              transport,
              serverName,
            }),
          } as unknown as Connection;
          vi.mocked(mockConnection).start = vi.fn();
          vi.mocked(mockConnection).stop = vi.fn();
          // Tie the connection's lifecycle to the scope to test scope lifecycle management
          scope.onEnd(() => {
            void mockConnection.stop();
          });

          fakeRemoteParticipantsStreams.set(
            keyFor({ transport, serverName }),
            fakeRemoteParticipants$,
          );
          return mockConnection;
        },
      );
  });

  test("Should report connections with the remote participants", () => {
    withTestScheduler(({ expectObservable, behavior }) => {
      // Setup the fake participants streams behavior
      // ==============================
      fakeRemoteParticipantsStreams.set(
        keyFor(TRANSPORT_1),
        behavior("oa-b", {
          o: [],
          a: [{ identity: "user1A" } as RemoteParticipant],
          b: [
            { identity: "user1A" } as RemoteParticipant,
            { identity: "user1B" } as RemoteParticipant,
          ],
        }),
      );

      fakeRemoteParticipantsStreams.set(
        keyFor(TRANSPORT_2),
        behavior("o-a", {
          o: [],
          a: [{ identity: "user2A" } as RemoteParticipant],
        }),
      );
      // ==============================

      const connectionMap$ = createConnectionMap$({
        scope: testScope,
        connectionFactory: fakeConnectionFactory,
        localTransport: TRANSPORT_1,
        remoteTransports$: behavior("a", {
          a: new Epoch([TRANSPORT_1, TRANSPORT_2], 0),
        }),
        logger,
        ownMembershipIdentity: ownMemberMock,
      });

      expectObservable(connectionMap$).toBe("abcd", {
        a: expect.toSatisfy((e) => {
          const data: ConnectionMap = e.value;
          expect(data.getConnections().length).toBe(2);
          expect(data.getParticipantsForTransport(TRANSPORT_1).length).toBe(0);
          expect(data.getParticipantsForTransport(TRANSPORT_2).length).toBe(0);
          return true;
        }),
        b: expect.toSatisfy((e) => {
          const data: ConnectionMap = e.value;
          expect(data.getConnections().length).toBe(2);
          expect(data.getParticipantsForTransport(TRANSPORT_1).length).toBe(1);
          expect(data.getParticipantsForTransport(TRANSPORT_2).length).toBe(0);
          expect(
            data.getParticipantsForTransport(TRANSPORT_1)[0].identity,
          ).toBe("user1A");
          return true;
        }),
        c: expect.toSatisfy((e) => {
          const data: ConnectionMap = e.value;
          expect(data.getConnections().length).toBe(2);
          expect(data.getParticipantsForTransport(TRANSPORT_1).length).toBe(1);
          expect(data.getParticipantsForTransport(TRANSPORT_2).length).toBe(1);
          expect(
            data.getParticipantsForTransport(TRANSPORT_1)[0].identity,
          ).toBe("user1A");
          expect(
            data.getParticipantsForTransport(TRANSPORT_2)[0].identity,
          ).toBe("user2A");
          return true;
        }),
        d: expect.toSatisfy((e) => {
          const data: ConnectionMap = e.value;
          expect(data.getConnections().length).toBe(2);
          expect(data.getParticipantsForTransport(TRANSPORT_1).length).toBe(2);
          expect(data.getParticipantsForTransport(TRANSPORT_2).length).toBe(1);
          expect(
            data.getParticipantsForTransport(TRANSPORT_1)[0].identity,
          ).toBe("user1A");
          expect(
            data.getParticipantsForTransport(TRANSPORT_1)[1].identity,
          ).toBe("user1B");
          expect(
            data.getParticipantsForTransport(TRANSPORT_2)[0].identity,
          ).toBe("user2A");
          return true;
        }),
      });
    });
  });
});
