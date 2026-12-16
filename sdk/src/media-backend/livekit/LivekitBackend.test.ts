/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import fetchMock from "fetch-mock";
import {
  ConnectionState as LivekitConnectionState,
  type Room as LivekitRoom,
  type RemoteParticipant,
} from "livekit-client";
import { logger } from "matrix-js-sdk/lib/logger";
import { type UnstableLivekitTransport } from "matrix-js-sdk/lib/matrixrtc";
import { BehaviorSubject, NEVER } from "rxjs";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

import { type BackendConnection, type RTCMember } from "../../api";
import { defaultSessionTimings } from "../../config";
import { E2eeType } from "../../encryption";
import {
  DuplicateIdentityError,
  MatrixRTCError,
  NoMatrix2AuthorizationService,
} from "../../errors";
import { constant } from "../../reactive/Behavior";
import { ObservableScope } from "../../reactive/ObservableScope";
import {
  flushPromises,
  mockEmitter,
  ownMemberMock,
  testScope,
} from "../../utils/test";
import { MediaConnectionState } from "../api";
import * as auth from "./auth";
import { type TransportLocator } from "./auth";
import { type Connection, type ConnectionState } from "./Connection";
import * as connectionFactory from "./ConnectionFactory";
import { toMediaConnectionState } from "./connectionState";
import {
  createLivekitBackend,
  createTransportRegistry,
  supportsDelegation,
} from "./LivekitBackend";
import {
  connectionTo,
  exampleServiceUrl,
  exampleSfuConfig,
  exampleTransport,
  mockRemoteParticipant,
} from "./test";

const locator = (
  transport: UnstableLivekitTransport,
  serverName = "example.org",
): TransportLocator => ({ transport, serverName });

const otherTransport: UnstableLivekitTransport = {
  type: "livekit",
  livekit_service_url: "https://other.example.org",
};

describe("createTransportRegistry", () => {
  it("connects to a transport once however many members are on it, and drops it with the last", () => {
    const registry = createTransportRegistry(testScope());
    const transports = (): UnstableLivekitTransport[] =>
      registry.transports$.value.value.map((t) => t.transport);
    const alice = new ObservableScope();
    const bob = new ObservableScope();

    registry.follow(alice, new BehaviorSubject(locator(exampleTransport)));
    registry.follow(bob, new BehaviorSubject(locator(exampleTransport)));
    expect(transports()).toEqual([exampleTransport]);

    alice.end();
    expect(transports()).toEqual([exampleTransport]);

    bob.end();
    expect(transports()).toEqual([]);
  });

  it("follows a member that changes transport", () => {
    const registry = createTransportRegistry(testScope());
    const transport$ = new BehaviorSubject<TransportLocator | undefined>(
      locator(exampleTransport),
    );

    registry.follow(testScope(), transport$);
    transport$.next(locator(otherTransport));
    expect(registry.transports$.value.value).toEqual([locator(otherTransport)]);

    transport$.next(undefined);
    expect(registry.transports$.value.value).toEqual([]);
  });

  it("is safe to release after the registry's own scope has ended", () => {
    const scope = new ObservableScope();
    const registry = createTransportRegistry(scope);
    const member = new ObservableScope();
    registry.follow(member, new BehaviorSubject(locator(exampleTransport)));

    scope.end();
    expect(() => member.end()).not.toThrow();
  });
});

describe("supportsDelegation", () => {
  afterEach(() => fetchMock.reset());
  const endpoint = `${exampleServiceUrl}/delegate_delayed_leave`;

  it.each([
    ["anything but a 404", 401, true],
    ["a 404", 404, false],
  ])("reads %s as the answer", async (_name, status, expected) => {
    fetchMock.post(endpoint, status);
    await expect(
      supportsDelegation(endpoint, "transport", logger),
    ).resolves.toBe(expected);
  });

  it("assumes no support where the probe itself fails", async () => {
    fetchMock.post(endpoint, { throws: new TypeError("CORS") });
    await expect(
      supportsDelegation(endpoint, "transport", logger),
    ).resolves.toBe(false);
  });
});

describe("toMediaConnectionState", () => {
  it("maps every state and passes an error through", () => {
    expect(toMediaConnectionState({ state: "initialized" })).toBe(
      MediaConnectionState.Initialized,
    );
    expect(
      toMediaConnectionState({
        state: "started",
        livekitState: LivekitConnectionState.Connected,
      }),
    ).toBe(MediaConnectionState.Connected);
    expect(
      toMediaConnectionState({
        state: "started",
        livekitState: LivekitConnectionState.SignalReconnecting,
      }),
    ).toBe(MediaConnectionState.Reconnecting);
    expect(toMediaConnectionState({ state: "stopped" })).toBe(
      MediaConnectionState.Stopped,
    );
    const error = new MatrixRTCError("gone");
    expect(toMediaConnectionState({ state: "error", error })).toBe(error);
  });
});

describe("createLivekitBackend", () => {
  const homeserver = "https://matrix.example.org";
  const urlTransport: UnstableLivekitTransport = {
    type: "livekit",
    url: "wss://sfu.example.org",
  };
  const bothTransport: UnstableLivekitTransport = {
    ...urlTransport,
    ...exampleTransport,
  };
  const client = {
    baseUrl: homeserver,
    getOpenIdToken: vi.fn(),
    getLivekitToken: vi.fn(),
    delegateDelayedLeave: vi.fn(),
  };
  /** The connections the stubbed factory handed out, with their participants to drive. */
  let connections: {
    connection: Connection;
    participants$: BehaviorSubject<RemoteParticipant[]>;
    state$: BehaviorSubject<ConnectionState>;
  }[];
  /** The token a transport resolves to here: a room of its own on the SFU or service it names. */
  const configFor = (transport: UnstableLivekitTransport): auth.SFUConfig => {
    const flow = auth.chooseAuthFlow(transport, true);
    return exampleSfuConfig(flow.kind === "csApi" ? flow.url : flow.serviceUrl);
  };
  const sfuConfig = configFor(exampleTransport);
  /** The connection made for the room `transport` resolves to here. */
  const connectionFor = (
    transport: UnstableLivekitTransport,
  ): (typeof connections)[number] | undefined =>
    connections.find(
      ({ connection }) => connection.config.url === configFor(transport).url,
    );
  /** Stands in for the publisher's token request, which the backend makes itself. */
  let authenticate: MockInstance<typeof auth.authenticateWithFallback>;
  /** Stands in for the subscriber token requests of the remote transports. */
  let getSFUConfig: MockInstance<typeof auth.getSFUConfig>;
  /** What the backend built the factory with. */
  let factoryArgs: ConstructorParameters<
    typeof connectionFactory.LivekitConnectionFactory
  >;
  const connected: ConnectionState = {
    state: "started",
    livekitState: LivekitConnectionState.Connected,
  };

  /** Stands in for the factory: connections whose state and participants the test drives. */
  function stubFactory(initialState: ConnectionState): void {
    vi.spyOn(connectionFactory, "LivekitConnectionFactory").mockImplementation(
      function (
        this: unknown,
        ...args: ConstructorParameters<
          typeof connectionFactory.LivekitConnectionFactory
        >
      ) {
        factoryArgs = args;
        return {
          createConnection: (
            scope: ObservableScope,
            config: auth.SFUConfig,
          ): Connection => {
            const participants$ = new BehaviorSubject<RemoteParticipant[]>([]);
            const state$ = new BehaviorSubject<ConnectionState>(initialState);
            const connection = {
              ...connectionTo(config),
              state$,
              remoteParticipants$: scope.behavior(participants$),
              livekitRoom: fakeLivekitRoom(),
              start: vi.fn(async () => Promise.resolve()),
              stop: vi.fn(async () => Promise.resolve()),
            } as unknown as Connection;
            connections.push({ connection, participants$, state$ });
            return connection;
          },
        } as unknown as connectionFactory.LivekitConnectionFactory;
      },
    );
  }

  beforeEach(() => {
    connections = [];
    stubFactory(connected);
    authenticate = vi
      .spyOn(auth, "authenticateWithFallback")
      .mockImplementation(async ({ transport }) =>
        Promise.resolve({
          config: configFor(transport),
          flow: auth.chooseAuthFlow(transport, true),
        }),
      );
    getSFUConfig = vi
      .spyOn(auth, "getSFUConfig")
      .mockImplementation(async ({ flow }) =>
        Promise.resolve(
          exampleSfuConfig(flow.kind === "csApi" ? flow.url : flow.serviceUrl),
        ),
      );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fetchMock.reset();
  });

  function backend(): ReturnType<typeof createLivekitBackend> {
    return createLivekitBackend(
      testScope(),
      {
        roomId: "!room:example.org",
        slotId: "m.call#ROOM",
        ownMembershipIdentity: ownMemberMock,
        publish: [],
        encryptionSystem: { kind: E2eeType.NONE },
        mediaKeys$: NEVER,
        timings: defaultSessionTimings,
        logger,
      },
      { client },
    );
  }

  // Delegation goes through whichever service authenticates us as a
  // publisher.
  it.each([
    ["a JWT service that delegates", exampleTransport, 401, true],
    ["a JWT service that does not delegate", exampleTransport, 404, false],
    ["the homeserver over the JWT service", bothTransport, 404, true],
    ["the homeserver", urlTransport, 404, true],
  ])(
    "prepares the local transport for delegation through %s",
    async (_name, transport, serviceStatus, expected) => {
      fetchMock.post(
        `${exampleServiceUrl}/delegate_delayed_leave`,
        serviceStatus,
      );

      const capabilities = await backend().prepareLocalTransport(transport);

      expect(capabilities).toEqual({ canDelegateDelayedLeave: expected });
      // Only the service that issued the publisher's token is asked.
      expect(
        fetchMock.called(`${exampleServiceUrl}/delegate_delayed_leave`),
      ).toBe(transport === exampleTransport);
      expect(authenticate).toHaveBeenCalledWith(
        expect.objectContaining({
          transport,
          serverName: "example.org",
          role: "publisher",
        }),
      );
      // The one connection is made with the token that request returned
      expect(connections).toHaveLength(1);
      expect(connections[0].connection.config).toEqual(configFor(transport));
    },
  );

  it("hands every connection the factory makes the receive video choice, true until set", () => {
    const b = backend();
    const receiveVideo$ = factoryArgs[2];
    expect(receiveVideo$.value).toBe(true);

    b.setReceiveVideo(false);
    expect(receiveVideo$.value).toBe(false);
    b.setReceiveVideo(true);
    expect(receiveVideo$.value).toBe(true);
  });

  it("prepares a remote SFU's transport on its homeserver, where delegation is not possible", async () => {
    // A token through the homeserver means delegation, unless the SFU is
    // another homeserver's.
    const remoteTransport: UnstableLivekitTransport = {
      type: "livekit",
      url: "wss://sfu.sample.com",
      server_name: "sample.com",
    };

    const capabilities = await backend().prepareLocalTransport(remoteTransport);

    expect(capabilities).toEqual({ canDelegateDelayedLeave: false });
    expect(authenticate).toHaveBeenCalledWith(
      expect.objectContaining({ serverName: "sample.com", role: "publisher" }),
    );
    expect(connections).toHaveLength(1);
  });

  it("holds the publisher token before the join, and before any connection exists", async () => {
    fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
    const token = Promise.withResolvers<auth.AuthenticatedTransport>();
    authenticate.mockReturnValue(token.promise);

    const b = backend();
    let prepared = false;
    const preparing = b
      .prepareLocalTransport(exampleTransport)
      .then(() => (prepared = true));
    await flushPromises();
    expect(prepared).toBe(false);
    expect(authenticate).toHaveBeenCalledWith(
      expect.objectContaining({
        transport: exampleTransport,
        serverName: "example.org",
        role: "publisher",
      }),
    );
    expect(connections).toHaveLength(0);
    expect(b.local.mediaConnection$.value).toEqual({
      transport: exampleTransport,
      serverName: "example.org",
      state: MediaConnectionState.Preparing,
      resolved: undefined,
    });

    token.resolve({
      config: sfuConfig,
      flow: { kind: "openID", serviceUrl: exampleServiceUrl },
    });
    await preparing;
    expect(prepared).toBe(true);
    // The publisher connection is handed the token instead of fetching its own
    expect(connections).toHaveLength(1);
    expect(connections[0].connection.config).toBe(sfuConfig);
    expect(b.local.mediaConnection$.value?.state).toBe(
      MediaConnectionState.Connected,
    );
  });

  it("asks for no remote token before ours is in hand", async () => {
    fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
    const token = Promise.withResolvers<auth.AuthenticatedTransport>();
    authenticate.mockReturnValue(token.promise);
    const b = backend();
    b.mediaFor(testScope(), {
      local: false,
      rtcBackendIdentity: "bob",
      backendIdentities: ["bob"],
      userId: "@bob:example.org",
      deviceId: "DEV000",
      memberId: "bob",
      matrixEventId$: constant("$bob"),
      mediaConnection$: constant({
        transport: otherTransport,
        serverName: "example.org",
        state: MediaConnectionState.Uninitialized,
        resolved: undefined,
      }),
      applicationData$: constant({}),
      displayName$: constant("Bob"),
      avatarUrl$: constant(undefined),
    });

    const preparing = b.prepareLocalTransport(exampleTransport);
    await flushPromises();
    expect(connections).toHaveLength(0);

    token.resolve({
      config: sfuConfig,
      flow: { kind: "openID", serviceUrl: exampleServiceUrl },
    });
    await preparing;
    expect(connections).toHaveLength(2);
  });

  it("fails the preparation with the token request's error, and reports it as the local connection's", async () => {
    const error = new NoMatrix2AuthorizationService(new Error("404"));
    authenticate.mockRejectedValue(error);
    const b = backend();

    await expect(b.prepareLocalTransport(urlTransport)).rejects.toBe(error);

    expect(connections).toHaveLength(0);
    expect(b.local.mediaConnection$.value?.state).toBe(error);
  });

  it("publishes and delegates through the JWT service where the CS API is found missing", async () => {
    fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 401);
    const delegate = vi.spyOn(auth, "delegateDelayedLeave").mockResolvedValue();
    const flow = { kind: "openID", serviceUrl: exampleServiceUrl } as const;
    authenticate.mockResolvedValue({ config: sfuConfig, flow });

    const b = backend();
    expect(await b.prepareLocalTransport(bothTransport)).toEqual({
      canDelegateDelayedLeave: true,
    });

    expect(connections).toHaveLength(1);
    expect(connections[0].connection.config).toBe(sfuConfig);
    expect(
      fetchMock.called(`${exampleServiceUrl}/delegate_delayed_leave`),
    ).toBe(true);

    await b.delegateDelayedLeave("delay-1");
    expect(delegate.mock.calls[0][0].flow).toEqual(flow);
  });

  it("delegates the leave through the flow that authenticated the publisher", async () => {
    const delegate = vi.spyOn(auth, "delegateDelayedLeave").mockResolvedValue();
    const b = backend();
    await expect(b.delegateDelayedLeave("delay-1")).rejects.toThrow(
      "No local transport",
    );

    await b.prepareLocalTransport(urlTransport);
    await b.delegateDelayedLeave("delay-1");

    expect(delegate).toHaveBeenCalledWith(
      expect.objectContaining({
        client,
        membership: ownMemberMock,
        flow: { kind: "csApi", url: "wss://sfu.example.org" },
        roomId: "!room:example.org",
        slotId: "m.call#ROOM",
        delayId: "delay-1",
        delayTimeoutMs: defaultSessionTimings.delegatedDelayedLeave.delay_ms,
      }),
    );
  });

  describe("mediaFor", () => {
    // A member advertising both a `url` and a `livekit_service_url` may have
    // authenticated through either flow, so it has two candidate identities
    const legacyId = "@bob:example.org:DEV000";
    const hashedId = "2qkXfWz1S7jQmU0bJ6yN8aVtR3pLcDgHe9oZxKwMiA4";

    /** A member's connection as the slot hands it out before the backend holds one. */
    function uninitialized(
      transport: UnstableLivekitTransport,
    ): BackendConnection {
      return {
        transport,
        serverName: "example.org",
        state: MediaConnectionState.Uninitialized,
        resolved: undefined,
      };
    }

    function bob(
      transport: UnstableLivekitTransport,
      backendIdentities: string[],
    ): RTCMember {
      return {
        local: false,
        rtcBackendIdentity: legacyId,
        backendIdentities,
        userId: "@bob:example.org",
        deviceId: "DEV000",
        memberId: legacyId,
        matrixEventId$: constant("$bob"),
        mediaConnection$: constant(uninitialized(transport)),
        applicationData$: constant({}),
        displayName$: constant("Bob"),
        avatarUrl$: constant(undefined),
      };
    }

    async function prepared(): Promise<
      ReturnType<typeof createLivekitBackend>
    > {
      fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
      const b = backend();
      await b.prepareLocalTransport(bothTransport);
      return b;
    }

    it.each([
      ["legacy", legacyId],
      ["hashed", hashedId],
    ])(
      "matches a member with two candidate identities publishing under the %s one",
      async (_name, identity) => {
        const b = await prepared();
        const { media } = b.mediaFor(
          testScope(),
          bob(bothTransport, [hashedId, legacyId]),
        );
        await flushPromises();
        // Bob is on our transport, so his media arrives on the publisher
        // connection
        expect(connections).toHaveLength(1);
        expect(media.tracks$.value).toBeNull();

        connections[0].participants$.next([
          mockRemoteParticipant({ identity, trackPublications: new Map() }),
        ]);
        await flushPromises();
        expect(media.tracks$.value).toEqual([]);
      },
    );

    it("reaches a url + livekit_service_url member through the JWT service where our transport names no url", async () => {
      fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
      const b = backend();
      await b.prepareLocalTransport(exampleTransport);
      const { media } = b.mediaFor(
        testScope(),
        bob(bothTransport, [hashedId, legacyId]),
      );
      await flushPromises();
      // Bob's token comes from our JWT service, not through a client-server
      // API our homeserver does not have, and leads to the room we are in
      expect(getSFUConfig).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          flow: { kind: "openID", serviceUrl: exampleServiceUrl },
          role: "subscriber",
        }),
      );
      expect(connections).toHaveLength(1);

      connections[0].participants$.next([
        mockRemoteParticipant({
          identity: hashedId,
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);
    });

    it("does not match a member with two candidate identities to anyone else", async () => {
      const b = await prepared();
      const { media } = b.mediaFor(
        testScope(),
        bob(bothTransport, [hashedId, legacyId]),
      );
      connections[0].participants$.next([
        mockRemoteParticipant({
          identity: "@stranger:example.org:DEV999",
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toBeNull();
    });

    it("has no media for a member on another transport until it shows up there", async () => {
      const b = await prepared();
      const { media } = b.mediaFor(
        testScope(),
        bob(otherTransport, [legacyId]),
      );
      await flushPromises();
      const remote = connectionFor(otherTransport);
      expect(remote).toBeDefined();

      // The same identity on our own transport is someone else's room
      connections[0].participants$.next([
        mockRemoteParticipant({
          identity: legacyId,
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toBeNull();

      remote!.participants$.next([
        mockRemoteParticipant({
          identity: legacyId,
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);
    });

    it("follows a member to a new transport, and drops the old connection with it", async () => {
      const b = await prepared();
      const mediaConnection$ = new BehaviorSubject(
        uninitialized(bothTransport),
      );
      const { media } = b.mediaFor(testScope(), {
        ...bob(bothTransport, [legacyId]),
        mediaConnection$,
      });
      connections[0].participants$.next([
        mockRemoteParticipant({
          identity: legacyId,
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);

      mediaConnection$.next(uninitialized(otherTransport));
      await flushPromises();

      expect(media.tracks$.value).toBeNull();
      const remote = connectionFor(otherTransport);
      expect(remote).toBeDefined();
      const transports = b.connections$.value.map(({ transport }) => transport);
      expect(transports).toHaveLength(2);
      expect(transports).toEqual(
        expect.arrayContaining([bothTransport, otherTransport]),
      );

      mediaConnection$.next(uninitialized(bothTransport));
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);
      expect(b.connections$.value.map(({ transport }) => transport)).toEqual([
        bothTransport,
      ]);
    });

    it("has no media for a member without a transport, and opens no connection", async () => {
      const b = await prepared();
      const { media } = b.mediaFor(testScope(), {
        ...bob(bothTransport, [legacyId]),
        mediaConnection$: constant(undefined),
      });
      await flushPromises();

      expect(media.tracks$.value).toBeNull();
      expect(connections).toHaveLength(1);
    });

    it("connects to a remote member's transport on the member's homeserver", async () => {
      const b = await prepared();
      const carlsTransport: UnstableLivekitTransport = {
        type: "livekit",
        url: "wss://sfu.sample.com",
      };
      b.mediaFor(testScope(), {
        ...bob(carlsTransport, ["carl-hashed"]),
        userId: "@carl:sample.com",
      });
      await flushPromises();

      expect(getSFUConfig).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          flow: { kind: "csApi", url: carlsTransport.url },
          serverName: "sample.com",
          role: "subscriber",
        }),
      );
      expect(connectionFor(carlsTransport)).toBeDefined();
    });

    it("connects to a remote publisher's transport on the SFU's homeserver", async () => {
      const b = await prepared();
      // Dave has no SFU of his own and publishes on sample.com's
      const remoteTransport: UnstableLivekitTransport = {
        type: "livekit",
        url: "wss://sfu.sample.com",
        server_name: "sample.com",
      };
      b.mediaFor(testScope(), {
        ...bob(remoteTransport, ["dave-hashed"]),
        userId: "@dave:example.org",
      });
      await flushPromises();

      expect(getSFUConfig).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          flow: { kind: "csApi", url: remoteTransport.url },
          serverName: "sample.com",
          role: "subscriber",
        }),
      );
      expect(connectionFor(remoteTransport)).toBeDefined();
    });

    it("shows a member on another homeserver's transport from the one connection to the room both lead to", async () => {
      const b = await prepared();
      // sample.com runs its own token service in front of our SFU
      const viaSample: UnstableLivekitTransport = {
        type: "livekit",
        url: urlTransport.url,
      };
      getSFUConfig.mockResolvedValue({
        ...configFor(bothTransport),
        jwt: "theirs",
        livekitIdentity: "hashed",
      });
      const { media, connection$ } = b.mediaFor(testScope(), {
        ...bob(viaSample, ["carl-hashed"]),
        userId: "@carl:sample.com",
      });
      await flushPromises();

      // Two token requests, one room, so one connection
      expect(getSFUConfig).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ serverName: "sample.com" }),
      );
      expect(connections).toHaveLength(1);
      expect(b.connections$.value.map((c) => c.serverName)).toEqual([
        "example.org",
        "sample.com",
      ]);
      expect(connection$.value?.state).toBe(MediaConnectionState.Connected);
      // What is reported is the token in use, ours, not the one fetched for
      // the transport that shares the connection
      expect(connection$.value?.resolved).toBe(
        b.local.mediaConnection$.value?.resolved,
      );

      connections[0].participants$.next([
        mockRemoteParticipant({
          identity: "carl-hashed",
          trackPublications: new Map(),
        }),
      ]);
      await flushPromises();
      expect(media.tracks$.value).toEqual([]);

      // The shared connection's state is every transport's state
      connections[0].state$.next({
        state: "started",
        livekitState: LivekitConnectionState.Reconnecting,
      });
      expect(b.connections$.value.map((c) => c.state)).toEqual([
        MediaConnectionState.Reconnecting,
        MediaConnectionState.Reconnecting,
      ]);
    });

    it("reports a member's transport as preparing, then resolved, then by its connection", async () => {
      const b = await prepared();
      const token = Promise.withResolvers<auth.SFUConfig>();
      getSFUConfig.mockReturnValue(token.promise);
      const { media, connection$ } = b.mediaFor(
        testScope(),
        bob(otherTransport, [legacyId]),
      );
      const seen: BackendConnection[] = [];
      connection$.subscribe((c) => c && seen.push(c));
      await flushPromises();

      expect(seen).toEqual([
        {
          transport: otherTransport,
          serverName: "example.org",
          state: MediaConnectionState.Preparing,
          resolved: undefined,
        },
      ]);
      expect(connections).toHaveLength(1);

      const config = configFor(otherTransport);
      token.resolve(config);
      await flushPromises();

      expect(seen).toHaveLength(2);
      expect(seen[1]).toMatchObject({
        state: MediaConnectionState.Connected,
        resolved: { type: "livekit", url: config.url, token: config.jwt },
      });
      expect(connection$.value).toBe(b.connections$.value[1]);
      // No media before the connection carries the member
      expect(media.tracks$.value).toBeNull();

      // What was fetched is the same object for as long as the token is
      connectionFor(otherTransport)!.state$.next({
        state: "started",
        livekitState: LivekitConnectionState.Reconnecting,
      });
      expect(seen).toHaveLength(3);
      expect(seen[2].resolved).toBe(seen[1].resolved);
    });

    it("reports the error of a member's token request, and opens no connection for it", async () => {
      const b = await prepared();
      const error = new MatrixRTCError("refused");
      getSFUConfig.mockRejectedValue(error);
      const { media, connection$ } = b.mediaFor(
        testScope(),
        bob(otherTransport, [legacyId]),
      );
      await flushPromises();

      expect(connection$.value).toEqual({
        transport: otherTransport,
        serverName: "example.org",
        state: error,
        resolved: undefined,
      });
      expect(connections).toHaveLength(1);
      expect(media.tracks$.value).toBeNull();
      // Our own connection is not affected
      expect(b.local.mediaConnection$.value?.state).toBe(
        MediaConnectionState.Connected,
      );
    });

    it("reports an eviction on the connection we publish on as ours, and on another one as its members'", async () => {
      const b = await prepared();
      const { connection$ } = b.mediaFor(
        testScope(),
        bob(otherTransport, [legacyId]),
      );
      await flushPromises();

      const theirs = new DuplicateIdentityError();
      connectionFor(otherTransport)!.state$.next({
        state: "error",
        error: theirs,
      });
      // The call goes on: only an error on our own connection fails it
      expect(connection$.value?.state).toBe(theirs);
      expect(b.local.mediaConnection$.value?.state).toBe(
        MediaConnectionState.Connected,
      );

      const ours = new DuplicateIdentityError();
      connections[0].state$.next({ state: "error", error: ours });
      expect(b.local.mediaConnection$.value?.state).toBe(ours);
    });

    it("hands back the connection that carries the member, the very entry of connections$", async () => {
      fetchMock.post(`${exampleServiceUrl}/delegate_delayed_leave`, 404);
      const b = backend();
      // Memberships carry a `livekit_alias` the prepared transport lacks
      const asPublished = {
        livekit_alias: "!room:example.org",
        ...exampleTransport,
      } as unknown as UnstableLivekitTransport;
      const member = bob(asPublished, [legacyId]);
      const { connection$ } = b.mediaFor(testScope(), member);
      expect(connection$.value).toBeUndefined();
      expect(b.local.mediaConnection$.value).toBeUndefined();

      await b.prepareLocalTransport(exampleTransport);
      expect(connection$.value).toEqual({
        transport: exampleTransport,
        serverName: "example.org",
        state: MediaConnectionState.Connected,
        resolved: {
          type: "livekit",
          url: sfuConfig.url,
          token: sfuConfig.jwt,
          roomAlias: sfuConfig.livekitAlias,
          identity: sfuConfig.livekitIdentity,
        },
      });
      expect(b.connections$.value).toHaveLength(1);
      expect(connection$.value).toBe(b.connections$.value[0]);
      expect(b.local.mediaConnection$.value).toBe(b.connections$.value[0]);

      connections[0].state$.next({
        state: "started",
        livekitState: LivekitConnectionState.Reconnecting,
      });
      expect(connection$.value?.state).toBe(MediaConnectionState.Reconnecting);
      expect(connection$.value).toBe(b.connections$.value[0]);
    });
  });
});

/** The parts of a LiveKit room the local media and the member media read. */
function fakeLivekitRoom(): LivekitRoom {
  return {
    options: {},
    setE2EEEnabled: vi.fn(),
    localParticipant: {
      ...mockEmitter(),
      trackPublications: new Map(),
      getTrackPublication: () => undefined,
    },
    remoteParticipants: new Map(),
    ...mockEmitter(),
  } as unknown as LivekitRoom;
}
